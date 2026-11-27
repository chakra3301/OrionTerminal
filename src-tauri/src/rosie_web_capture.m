#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>

typedef void (*OrionCaptureReply)(void *, const void *, size_t);

@interface OrionWebCapture : NSObject <WKNavigationDelegate>
@property (strong) WKWebView *web;
@property (assign) OrionCaptureReply reply;
@property (assign) void *context;
@property (assign) BOOL started;
- (void)finish:(NSData *)png;
@end

@implementation OrionWebCapture
- (void)finish:(NSData *)png {
    if (!self.reply) return;
    OrionCaptureReply reply = self.reply;
    self.reply = NULL;
    [self.web stopLoading];
    self.web.navigationDelegate = nil;
    self.web = nil;
    reply(self.context, png.bytes, png.length);
}

- (void)webView:(WKWebView *)webView decidePolicyForNavigationAction:(WKNavigationAction *)action decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
    NSString *url = action.request.URL.absoluteString;
    BOOL local = [url isEqualToString:@"about:blank"] || [url isEqualToString:@"about:srcdoc"];
    decide(local && action.targetFrame ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}

- (void)webView:(WKWebView *)webView didFinishNavigation:(WKNavigation *)navigation {
    if (self.started) return;
    self.started = YES;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        if (!self.reply) return;
        WKSnapshotConfiguration *snapshot = [WKSnapshotConfiguration new];
        snapshot.rect = webView.bounds;
        snapshot.snapshotWidth = @1690;
        snapshot.afterScreenUpdates = YES;
        [webView takeSnapshotWithConfiguration:snapshot completionHandler:^(NSImage *image, NSError *error) {
            CGImageRef pixels = [image CGImageForProposedRect:NULL context:nil hints:nil];
            NSBitmapImageRep *bitmap = pixels ? [[NSBitmapImageRep alloc] initWithCGImage:pixels] : nil;
            [self finish:[bitmap representationUsingType:NSBitmapImageFileTypePNG properties:@{}]];
        }];
    });
}
@end

void orion_capture_website(const void *bytes, size_t length, void *context, OrionCaptureReply reply) {
    NSString *html = [[NSString alloc] initWithBytes:bytes length:length encoding:NSUTF8StringEncoding];
    OrionWebCapture *capture = [OrionWebCapture new];
    capture.context = context;
    capture.reply = reply;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 9 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        [capture finish:nil];
    });
    NSArray<NSString *> *schemes = @[@"^http:", @"^https:", @"^file:", @"^ftp:", @"^ws:", @"^wss:"];
    NSMutableArray *rules = [NSMutableArray array];
    for (NSString *pattern in schemes) {
        [rules addObject:@{@"trigger": @{@"url-filter": pattern}, @"action": @{@"type": @"block"}}];
    }
    NSData *data = [NSJSONSerialization dataWithJSONObject:rules options:0 error:NULL];
    NSString *encoded = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    [WKContentRuleListStore.defaultStore compileContentRuleListForIdentifier:@"orion-website-capture-offline-v1"
        encodedContentRuleList:encoded completionHandler:^(WKContentRuleList *list, NSError *error) {
        if (!capture.reply) return;
        if (!list || !html) { [capture finish:nil]; return; }
        WKWebViewConfiguration *configuration = [WKWebViewConfiguration new];
        configuration.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
        [configuration.userContentController addContentRuleList:list];
        capture.web = [[WKWebView alloc] initWithFrame:NSMakeRect(0, 0, 1690, 760) configuration:configuration];
        capture.web.navigationDelegate = capture;
        [capture.web loadHTMLString:html baseURL:nil];
    }];
}
