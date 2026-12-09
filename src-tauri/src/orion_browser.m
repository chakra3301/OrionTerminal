#import <AppKit/AppKit.h>
#import <QuartzCore/QuartzCore.h>
#import <WebKit/WebKit.h>

typedef void (*BrowserReply)(void *, const void *, size_t);
typedef void (^BrowserResult)(NSDictionary *);

static BOOL webURL(NSURL *url) {
    return url.host.length && !url.user.length && !url.password.length &&
        ([url.scheme.lowercaseString isEqualToString:@"http"] || [url.scheme.lowercaseString isEqualToString:@"https"]);
}

static NSNumber *effectivePort(NSURL *url) {
    return url.port ?: ([url.scheme.lowercaseString isEqualToString:@"https"] ? @443 : @80);
}

static BOOL sameOrigin(NSURL *source, NSURL *target) {
    return webURL(source) && webURL(target) && [source.scheme.lowercaseString isEqualToString:target.scheme.lowercaseString] &&
        [source.host.lowercaseString isEqualToString:target.host.lowercaseString] && [effectivePort(source) isEqual:effectivePort(target)];
}

@interface OrionBrowserSurface : NSView
@property (assign, nonatomic) NSRect cutout;
@end

@implementation OrionBrowserSurface
- (void)setCutout:(NSRect)cutout {
    cutout = NSIntersectionRect(self.bounds, cutout);
    CAShapeLayer *mask = (CAShapeLayer *)self.layer.mask;
    if (NSIsEmptyRect(cutout)) {
        _cutout = NSZeroRect;
        self.layer.mask = nil;
        return;
    }
    if (mask && NSEqualRects(_cutout, cutout) && NSEqualRects(mask.frame, self.bounds)) return;
    _cutout = cutout;
    CGMutablePathRef path = CGPathCreateMutable();
    CGPathAddRect(path, NULL, self.bounds);
    CGPathAddRect(path, NULL, _cutout);
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    if (!mask) {
        mask = [CAShapeLayer layer];
        mask.fillRule = kCAFillRuleEvenOdd;
        self.layer.mask = mask;
    }
    mask.frame = self.bounds;
    mask.path = path;
    [CATransaction commit];
    CGPathRelease(path);
    self.layer.mask = mask;
}
- (NSView *)hitTest:(NSPoint)point {
    if (NSPointInRect([self convertPoint:point fromView:self.superview], self.cutout)) return nil;
    NSView *target = [super hitTest:point];
    return target == self ? nil : target;
}
@end

@interface OrionBrowserTab : WKWebView <WKNavigationDelegate, WKUIDelegate>
@property (copy) NSString *lease;
@property (copy) NSString *loadError;
@property (weak) WKWebView *studio;
@property (weak) OrionBrowserSurface *surface;
@property (strong) NSView *inputShield;
@property (copy) NSString *pendingDownload;
@property (copy) NSString *siteIcon;
@property (copy) NSString *iconScript;
@property (assign) NSUInteger documentGeneration;
@property (assign) NSUInteger navigationIntent;
@property (assign) BOOL waitingForRules;
@property (copy) NSString *profileID;
@property (strong) WKNavigation *pendingNavigation;
@property (copy) NSString *snapshotRevision;
@property (copy) NSString *snapshotURL;
@property (assign) BOOL screenshotAllowed;
@end

static NSString *const downloadHistoryKey = @"orion.browser.downloads";

static NSMutableArray<NSMutableDictionary *> *downloadHistory(void) {
    static NSMutableArray<NSMutableDictionary *> *history;
    if (!history) {
        history = [NSMutableArray array];
        for (NSDictionary *saved in [NSUserDefaults.standardUserDefaults arrayForKey:downloadHistoryKey]) {
            NSMutableDictionary *item = [saved mutableCopy];
            if ([item[@"status"] isEqual:@"saving"]) item[@"status"] = @"interrupted";
            [history addObject:item];
        }
    }
    return history;
}

static void saveDownloads(void) {
    [NSUserDefaults.standardUserDefaults setObject:downloadHistory() forKey:downloadHistoryKey];
}

API_AVAILABLE(macos(11.3))
@interface OrionBrowserDownloads : NSObject <WKDownloadDelegate>
@property (strong) NSMapTable<WKDownload *, OrionBrowserTab *> *owners;
@property (strong) NSMapTable<WKDownload *, NSMutableDictionary *> *active;
+ (instancetype)shared;
- (void)start:(WKDownload *)download fromTab:(OrionBrowserTab *)tab;
@end

@implementation OrionBrowserDownloads
+ (instancetype)shared {
    static OrionBrowserDownloads *manager;
    if (!manager) {
        manager = [OrionBrowserDownloads new];
        manager.active = [NSMapTable strongToStrongObjectsMapTable];
        manager.owners = [NSMapTable strongToStrongObjectsMapTable];
    }
    return manager;
}
- (void)start:(WKDownload *)download fromTab:(OrionBrowserTab *)tab {
    [self.owners setObject:tab forKey:download];
    download.delegate = self;
}
- (void)download:(WKDownload *)download decideDestinationUsingResponse:(NSURLResponse *)response suggestedFilename:(NSString *)filename completionHandler:(void (^)(NSURL *))completion {
    OrionBrowserTab *tab = [self.owners objectForKey:download];
    [self.owners removeObjectForKey:download];
    if (tab.lease || !tab.window || tab.hidden || tab.pendingDownload) { completion(nil); return; }
    tab.pendingDownload = filename.lastPathComponent;
    NSSavePanel *panel = [NSSavePanel savePanel];
    panel.nameFieldStringValue = tab.pendingDownload;
    [panel beginSheetModalForWindow:tab.window completionHandler:^(NSModalResponse result) {
        tab.pendingDownload = nil;
        NSURL *destination = result == NSModalResponseOK ? panel.URL : nil;
        if (destination && [NSFileManager.defaultManager fileExistsAtPath:destination.path]) {
            tab.loadError = @"Choose an unused name for the download.";
            destination = nil;
        }
        if (destination) {
            NSMutableDictionary *entry = [@{ @"id": NSUUID.UUID.UUIDString, @"name": destination.lastPathComponent,
                @"path": destination.path, @"status": @"saving" } mutableCopy];
            [self.active setObject:entry forKey:download];
            NSMutableArray *history = downloadHistory();
            [history insertObject:entry atIndex:0];
            if (history.count > 100) [history removeLastObject];
            saveDownloads();
        }
        completion(destination);
    }];
}
- (void)finish:(WKDownload *)download status:(NSString *)status {
    [self.owners removeObjectForKey:download];
    NSMutableDictionary *entry = [self.active objectForKey:download];
    if (!entry) return;
    entry[@"status"] = status;
    [self.active removeObjectForKey:download];
    saveDownloads();
}
- (void)downloadDidFinish:(WKDownload *)download { [self finish:download status:@"complete"]; }
- (void)download:(WKDownload *)download didFailWithError:(NSError *)error resumeData:(NSData *)resumeData {
    [self finish:download status:@"failed"];
}
@end

@implementation OrionBrowserTab
- (WKNavigation *)loadRequest:(NSURLRequest *)request {
    self.snapshotRevision = nil;
    self.pendingNavigation = [super loadRequest:request];
    return self.pendingNavigation;
}
- (void)webView:(WKWebView *)view decidePolicyForNavigationAction:(WKNavigationAction *)action decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
    if (!webURL(action.request.URL)) { decide(WKNavigationActionPolicyCancel); return; }
    if (@available(macOS 11.3, *)) {
        if (action.shouldPerformDownload) {
            decide(self.lease ? WKNavigationActionPolicyCancel : WKNavigationActionPolicyDownload);
            return;
        }
    }
    decide(WKNavigationActionPolicyAllow);
}
- (void)webView:(WKWebView *)view decidePolicyForNavigationResponse:(WKNavigationResponse *)response decisionHandler:(void (^)(WKNavigationResponsePolicy))decide {
    if (@available(macOS 11.3, *)) {
        if (response.forMainFrame && !response.canShowMIMEType) {
            decide(self.lease ? WKNavigationResponsePolicyCancel : WKNavigationResponsePolicyDownload);
            return;
        }
    }
    decide(WKNavigationResponsePolicyAllow);
}
- (WKWebView *)webView:(WKWebView *)view createWebViewWithConfiguration:(WKWebViewConfiguration *)configuration forNavigationAction:(WKNavigationAction *)action windowFeatures:(WKWindowFeatures *)features {
    if (!action.targetFrame && !self.lease && webURL(action.request.URL)) [self loadRequest:action.request];
    return nil;
}
- (void)webView:(WKWebView *)view navigationAction:(WKNavigationAction *)action didBecomeDownload:(WKDownload *)download API_AVAILABLE(macos(11.3)) {
    self.pendingNavigation = nil;
    [OrionBrowserDownloads.shared start:download fromTab:self];
}
- (void)webView:(WKWebView *)view navigationResponse:(WKNavigationResponse *)response didBecomeDownload:(WKDownload *)download API_AVAILABLE(macos(11.3)) {
    self.pendingNavigation = nil;
    [OrionBrowserDownloads.shared start:download fromTab:self];
}
- (void)webView:(WKWebView *)view didStartProvisionalNavigation:(WKNavigation *)navigation {
    self.snapshotRevision = nil;
    self.loadError = nil;
    self.documentGeneration++;
    self.siteIcon = nil;
}
- (void)webView:(WKWebView *)view didFinishNavigation:(WKNavigation *)navigation {
    if (navigation == self.pendingNavigation) self.pendingNavigation = nil;
    if (!webURL(self.URL) || !self.iconScript) return;
    NSUInteger generation = self.documentGeneration;
    NSURL *page = self.URL;
    [self callAsyncJavaScript:self.iconScript arguments:@{} inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld completionHandler:^(id value, NSError *error) {
        if (!error && generation == self.documentGeneration && sameOrigin(page, self.URL) && !self.loading &&
            [value isKindOfClass:NSString.class] && [value length] <= 8192 && [value hasPrefix:@"data:image/png;base64,iVBORw0KGgo"]) {
            self.siteIcon = value;
        }
    }];
}
- (void)webView:(WKWebView *)view didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    if (navigation == self.pendingNavigation) self.pendingNavigation = nil;
    if (error.code != NSURLErrorCancelled) self.loadError = error.localizedDescription;
}
- (void)webView:(WKWebView *)view didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    [self webView:view didFailProvisionalNavigation:navigation withError:error];
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)view {
    self.pendingNavigation = nil;
    self.loadError = @"The page stopped. Reload to continue.";
}
- (BOOL)performKeyEquivalent:(NSEvent *)event {
    NSEventModifierFlags shortcuts = event.modifierFlags & (NSEventModifierFlagCommand | NSEventModifierFlagShift | NSEventModifierFlagOption | NSEventModifierFlagControl);
    if (shortcuts == NSEventModifierFlagCommand) {
        NSString *key = event.charactersIgnoringModifiers.lowercaseString;
        if ([(@[@"l", @"r", @"t", @"w", @"k"]) containsObject:key]) {
            NSString *script = [NSString stringWithFormat:@"window.dispatchEvent(new CustomEvent('orion-browser-key',{detail:'%@'}))", key];
            [self.studio evaluateJavaScript:script completionHandler:nil];
            return YES;
        }
    }
    return [super performKeyEquivalent:event];
}
@end

static NSMutableDictionary<NSString *, OrionBrowserTab *> *tabs;
static OrionBrowserTab *presented;
static WKContentWorld *agentWorld;
static NSMutableDictionary<NSString *, WKWebsiteDataStore *> *browserProfiles;
static NSString *const adBlockerKey = @"orion.browser.adBlockerEnabled";
static NSString *const adRulesIdentifier = @"orion.browser.ads.v1";
static WKContentRuleList *adBlockerRules;
static NSMutableDictionary<NSString *, dispatch_block_t> *adBlockerWaiters;
static BOOL triedAdBlocker;

static BOOL adBlockerEnabled(void) {
    return ![NSUserDefaults.standardUserDefaults objectForKey:adBlockerKey] ||
        [NSUserDefaults.standardUserDefaults boolForKey:adBlockerKey];
}

static void applyAdBlocker(OrionBrowserTab *tab) {
    if (!adBlockerRules) return;
    WKUserContentController *controller = tab.configuration.userContentController;
    [controller removeContentRuleList:adBlockerRules];
    if (adBlockerEnabled()) [controller addContentRuleList:adBlockerRules];
}

static NSDictionary *adBlockerState(void) {
    BOOL enabled = adBlockerEnabled();
    NSString *status = !enabled ? @"off" : adBlockerRules ? @"active" : adBlockerWaiters ? @"starting" : @"unavailable";
    return @{@"enabled": @(enabled), @"status": status};
}

static void startAdBlocker(NSString *rules) {
    if (!adBlockerEnabled() || triedAdBlocker || !rules.length) return;
    triedAdBlocker = YES;
    adBlockerWaiters = [NSMutableDictionary dictionary];
    [WKContentRuleListStore.defaultStore compileContentRuleListForIdentifier:adRulesIdentifier encodedContentRuleList:rules
        completionHandler:^(WKContentRuleList *list, NSError *error) {
        dispatch_async(dispatch_get_main_queue(), ^{
            adBlockerRules = list;
            if (error) NSLog(@"Orion Browser could not compile ad rules: %@", error.localizedDescription);
            for (OrionBrowserTab *tab in tabs.allValues) applyAdBlocker(tab);
            NSArray<dispatch_block_t> *queued = adBlockerWaiters.allValues;
            adBlockerWaiters = nil;
            for (dispatch_block_t ready in queued) ready();
        });
    }];
}

static NSDictionary *state(OrionBrowserTab *tab) {
    return @{
        @"url": tab.URL.absoluteString ?: @"", @"title": tab.title ?: @"",
        @"loading": @(tab.loading || tab.pendingNavigation != nil || tab.waitingForRules), @"back": @(tab.canGoBack), @"forward": @(tab.canGoForward),
        @"failure": tab.loadError ?: @"", @"icon": tab.siteIcon ?: @""
    };
}

static void hideTab(OrionBrowserTab *tab) {
    if (!tab || tab.hidden) return;
    NSView *focused = [tab.window.firstResponder isKindOfClass:NSView.class] ? (NSView *)tab.window.firstResponder : nil;
    if ([focused isDescendantOf:tab]) [tab.window makeFirstResponder:tab.studio];
    tab.surface.cutout = NSZeroRect;
    tab.surface.hidden = YES;
    tab.hidden = YES;
}

static void leaseTab(OrionBrowserTab *tab, NSString *lease) {
    tab.snapshotRevision = nil;
    tab.lease = lease;
    tab.inputShield.hidden = !lease;
    if (lease && tab.window) [tab.window makeFirstResponder:tab.studio];
}

static BOOL isCurrentSnapshot(OrionBrowserTab *tab, NSString *lease, NSString *revision) {
    return [tab.lease isEqualToString:lease] && [tab.snapshotRevision isEqualToString:revision] &&
        [tab.snapshotURL isEqualToString:tab.URL.absoluteString] && !tab.loading && !tab.pendingNavigation;
}

static void captureTab(OrionBrowserTab *tab, NSString *lease, NSString *revision, BrowserResult reply) {
    if (!isCurrentSnapshot(tab, lease, revision) || !tab.screenshotAllowed || presented != tab || tab.hidden || !tab.window.visible) {
        reply(@{@"error": @"Show the shared page before taking a screenshot. Password screens are unavailable for capture."});
        return;
    }
    WKSnapshotConfiguration *configuration = [WKSnapshotConfiguration new];
    configuration.rect = tab.bounds;
    CGFloat width = NSWidth(configuration.rect), height = NSHeight(configuration.rect);
    configuration.snapshotWidth = @(MIN(width, 920.0 * width / MAX(width, height)));
    [tab takeSnapshotWithConfiguration:configuration completionHandler:^(NSImage *image, NSError *error) {
        if (!isCurrentSnapshot(tab, lease, revision) || presented != tab || tab.hidden || !tab.window.visible) {
            reply(@{@"error": @"The shared page changed before the screenshot finished."});
            return;
        }
        CGImageRef pixels = error ? NULL : [image CGImageForProposedRect:NULL context:nil hints:nil];
        NSBitmapImageRep *bitmap = pixels ? [[NSBitmapImageRep alloc] initWithCGImage:pixels] : nil;
        NSData *jpeg = [bitmap representationUsingType:NSBitmapImageFileTypeJPEG properties:@{NSImageCompressionFactor: @0.72}];
        if (jpeg.length > 320000) jpeg = [bitmap representationUsingType:NSBitmapImageFileTypeJPEG properties:@{NSImageCompressionFactor: @0.45}];
        reply(jpeg.length && jpeg.length <= 320000 ? @{@"jpeg": [jpeg base64EncodedStringWithOptions:0]} : @{@"error": @"The shared page could not be captured."});
    }];
}

static void captureBackdrop(OrionBrowserTab *tab, BrowserResult reply) {
    if (presented != tab || tab.hidden || NSIsEmptyRect(tab.surface.cutout) || !tab.window.visible || !webURL(tab.URL)) {
        reply(@{});
        return;
    }
    const NSUInteger document = tab.documentGeneration;
    NSURL *url = tab.URL;
    NSRect bounds = tab.bounds;
    WKSnapshotConfiguration *configuration = [WKSnapshotConfiguration new];
    configuration.rect = bounds;
    // The renderer blurs these pixels. A small sample is sufficient even on Retina.
    CGFloat width = NSWidth(bounds), height = NSHeight(bounds);
    configuration.snapshotWidth = @(MIN(MIN(width, 480.0), 640.0 * width / MAX(width, height)));
    configuration.afterScreenUpdates = NO;
    [tab takeSnapshotWithConfiguration:configuration completionHandler:^(NSImage *image, NSError *error) {
        if (error || !image || presented != tab || tab.hidden || NSIsEmptyRect(tab.surface.cutout) || !tab.window.visible ||
            document != tab.documentGeneration || ![url isEqual:tab.URL] || !NSEqualRects(bounds, tab.bounds)) {
            reply(@{});
            return;
        }
        CGImageRef pixels = [image CGImageForProposedRect:NULL context:nil hints:nil];
        NSBitmapImageRep *bitmap = pixels ? [[NSBitmapImageRep alloc] initWithCGImage:pixels] : nil;
        NSData *jpeg = [bitmap representationUsingType:NSBitmapImageFileTypeJPEG properties:@{NSImageCompressionFactor: @0.6}];
        reply(jpeg.length && jpeg.length <= 240000 ? @{ @"jpeg": [jpeg base64EncodedStringWithOptions:0], @"url": url.absoluteString } : @{});
    }];
}

static void operate(WKWebView *studio, NSDictionary *request, BrowserResult reply) {
    if (!tabs) {
        tabs = [NSMutableDictionary dictionary];
        browserProfiles = [NSMutableDictionary dictionary];
        agentWorld = [WKContentWorld worldWithName:@"Orion Browser agent"];
    }
    NSString *kind = request[@"kind"];
    BOOL setBlocker = [kind isEqualToString:@"set_ad_blocker"];
    if (setBlocker) {
        BOOL enabled = [request[@"enabled"] boolValue];
        if (enabled && !adBlockerEnabled() && !adBlockerRules && !adBlockerWaiters) triedAdBlocker = NO;
        [NSUserDefaults.standardUserDefaults setBool:enabled forKey:adBlockerKey];
        for (OrionBrowserTab *tab in tabs.allValues) applyAdBlocker(tab);
        if (!enabled && adBlockerWaiters.count) {
            NSArray<dispatch_block_t> *queued = adBlockerWaiters.allValues;
            [adBlockerWaiters removeAllObjects];
            for (dispatch_block_t ready in queued) ready();
        }
    }
    startAdBlocker(request[@"adRules"]);
    if (setBlocker || [kind isEqualToString:@"ad_blocker_status"]) { reply(adBlockerState()); return; }
    if ([kind isEqualToString:@"downloads"]) {
        NSMutableArray *items = [NSMutableArray array];
        for (NSDictionary *entry in downloadHistory()) {
            [items addObject:@{ @"id": entry[@"id"], @"name": entry[@"name"], @"status": entry[@"status"] }];
        }
        reply(@{ @"items": items });
        return;
    }
    if ([kind isEqualToString:@"reveal_download"]) {
        for (NSDictionary *entry in downloadHistory()) {
            if (![entry[@"id"] isEqual:request[@"id"]] || ![entry[@"status"] isEqual:@"complete"]) continue;
            if ([NSFileManager.defaultManager fileExistsAtPath:entry[@"path"]]) {
                [NSWorkspace.sharedWorkspace activateFileViewerSelectingURLs:@[[NSURL fileURLWithPath:entry[@"path"]]]];
                reply(@{});
                return;
            }
        }
        reply(@{ @"error": @"The downloaded file may have moved or been removed." });
        return;
    }
    NSString *key = request[@"tab"];
    OrionBrowserTab *tab = tabs[key];
    NSString *profile = request[@"profile"] ?: @"89FE82E5-4375-4E96-B092-25214B5D9309";
    BOOL navigate = [kind isEqualToString:@"navigate"];
    if (tab && navigate && ![tab.profileID isEqual:profile]) {
        reply(@{ @"error": @"This tab belongs to a different browser profile." });
        return;
    }
    if (!tab && navigate) {
        if (tabs.count >= 24) { reply(@{@"error": @"Close a browser tab before opening another."}); return; }
        WKWebViewConfiguration *configuration = [WKWebViewConfiguration new];
        WKWebsiteDataStore *store = browserProfiles[profile];
        if (!store) {
            NSUUID *identifier = [[NSUUID alloc] initWithUUIDString:profile];
            if (!identifier) { reply(@{ @"error": @"Invalid browser profile." }); return; }
            if (@available(macOS 14.0, *)) store = [WKWebsiteDataStore dataStoreForIdentifier:identifier];
            else store = [WKWebsiteDataStore nonPersistentDataStore];
            browserProfiles[profile] = store;
        }
        configuration.websiteDataStore = store;
        tab = [[OrionBrowserTab alloc] initWithFrame:NSMakeRect(0, 0, 1040, 710) configuration:configuration];
        tab.profileID = profile;
        tab.iconScript = request[@"iconScript"];
        applyAdBlocker(tab);
        tab.navigationDelegate = tab;
        tab.UIDelegate = tab;
        tab.hidden = YES;
        tab.studio = studio;
        tab.inputShield = [[NSView alloc] initWithFrame:tab.bounds];
        tab.inputShield.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
        tab.inputShield.hidden = YES;
        [tab addSubview:tab.inputShield positioned:NSWindowAbove relativeTo:nil];
        tabs[key] = tab;
    }
    if ([kind isEqualToString:@"present"]) {
        id frame = request[@"frame"];
        if (![frame isKindOfClass:NSArray.class]) {
            if (presented == tab) { hideTab(presented); presented = nil; }
            reply(@{});
            return;
        }
        if (!tab) { reply(@{}); return; }
        if (presented != tab) hideTab(presented);
        OrionBrowserSurface *surface = tab.surface;
        if (!surface) {
            surface = [[OrionBrowserSurface alloc] initWithFrame:NSZeroRect];
            surface.wantsLayer = YES;
            [studio addSubview:surface positioned:NSWindowAbove relativeTo:nil];
            [surface addSubview:tab];
            tab.surface = surface;
        }
        const CGFloat y = [frame[1] doubleValue], height = [frame[3] doubleValue];
        surface.frame = NSMakeRect([frame[0] doubleValue], studio.isFlipped ? y : NSHeight(studio.bounds) - y - height,
                                   [frame[2] doubleValue], height);
        tab.frame = surface.bounds;
        NSArray *cutout = [request[@"cutout"] isKindOfClass:NSArray.class] ? request[@"cutout"] : nil;
        surface.cutout = cutout ? NSMakeRect([cutout[0] doubleValue], height - [cutout[1] doubleValue] - [cutout[3] doubleValue],
                                           [cutout[2] doubleValue], [cutout[3] doubleValue]) : NSZeroRect;
        surface.hidden = NO;
        tab.hidden = NO;
        presented = tab;
        reply(@{});
        return;
    }
    if ([kind isEqualToString:@"close"]) {
        if (presented == tab) presented = nil;
        hideTab(tab);
        leaseTab(tab, nil);
        tab.navigationIntent++;
        tab.waitingForRules = NO;
        [adBlockerWaiters removeObjectForKey:key];
        [tab stopLoading];
        [tab.surface removeFromSuperview];
        [tabs removeObjectForKey:key];
        reply(@{});
        return;
    }
    if ([kind isEqualToString:@"revoke"]) {
        if ([tab.lease isEqualToString:request[@"lease"]]) leaseTab(tab, nil);
        reply(@{});
        return;
    }
    if ([kind isEqualToString:@"state"]) { reply(state(tab)); return; }
    if (!tab) { reply(@{@"error": @"This browser tab is closed."}); return; }
    if ([kind isEqualToString:@"backdrop"]) { captureBackdrop(tab, reply); return; }
    if ([kind isEqualToString:@"share"]) {
        if (tab.lease || !webURL(tab.URL)) { reply(@{@"error": @"Open a page before sharing the tab with Rosie."}); return; }
        leaseTab(tab, request[@"lease"]);
        reply(@{});
        return;
    }
    if ([kind isEqualToString:@"navigate"] || [kind isEqualToString:@"back"] ||
        [kind isEqualToString:@"forward"] || [kind isEqualToString:@"reload"] || [kind isEqualToString:@"stop"]) {
        leaseTab(tab, nil);
        tab.loadError = nil;
        tab.waitingForRules = NO;
        [adBlockerWaiters removeObjectForKey:key];
        NSUInteger intent = ++tab.navigationIntent;
        if ([kind isEqualToString:@"navigate"]) {
            NSURL *url = [NSURL URLWithString:request[@"url"]];
            if (!webURL(url)) { reply(@{@"error": @"Enter a valid web address."}); return; }
            if (!tab.URL && adBlockerEnabled() && adBlockerWaiters) {
                // Install the blocker before loading the first page. Never let a slow compiler hang browsing.
                tab.waitingForRules = YES;
                __weak OrionBrowserTab *weakTab = tab;
                dispatch_block_t load = ^{
                    OrionBrowserTab *current = weakTab;
                    if (!current.waitingForRules || intent != current.navigationIntent) return;
                    [adBlockerWaiters removeObjectForKey:key];
                    current.waitingForRules = NO;
                    [current loadRequest:[NSURLRequest requestWithURL:url]];
                };
                adBlockerWaiters[key] = load;
                dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 3 * NSEC_PER_SEC), dispatch_get_main_queue(), load);
            } else {
                [tab loadRequest:[NSURLRequest requestWithURL:url]];
            }
        } else if ([kind isEqualToString:@"back"]) tab.pendingNavigation = [tab goBack];
        else if ([kind isEqualToString:@"forward"]) tab.pendingNavigation = [tab goForward];
        else if ([kind isEqualToString:@"reload"]) tab.pendingNavigation = [tab reload];
        else { [tab stopLoading]; tab.pendingNavigation = nil; }
        reply(state(tab));
        return;
    }

    NSString *lease = request[@"lease"];
    if (![tab.lease isEqualToString:lease] || !webURL(tab.URL)) {
        reply(@{@"error": @"Rosie no longer controls this tab."});
        return;
    }
    if ([kind isEqualToString:@"snapshot"]) {
        NSString *script = request[@"script"];
        NSString *revision = request[@"revision"];
        NSString *url = tab.URL.absoluteString;
        tab.snapshotRevision = nil;
        [tab callAsyncJavaScript:script arguments:@{@"revision": revision} inFrame:nil inContentWorld:agentWorld completionHandler:^(id value, NSError *error) {
            if (![tab.lease isEqualToString:lease]) { reply(@{@"error": @"Rosie no longer controls this tab."}); return; }
            if (error || ![value isKindOfClass:NSDictionary.class] || ![url isEqualToString:tab.URL.absoluteString] || tab.loading || tab.pendingNavigation) {
                reply(@{@"error": @"Rosie could not read the current page."});
                return;
            }
            tab.snapshotRevision = revision;
            tab.snapshotURL = url;
            tab.screenshotAllowed = [value[@"screenshotAllowed"] boolValue];
            reply(value);
        }];
        return;
    }
    NSString *revision = request[@"generation"];
    if ([kind isEqualToString:@"capture"]) { captureTab(tab, lease, revision, reply); return; }
    BOOL follow = [kind isEqualToString:@"follow"];
    BOOL search = [kind isEqualToString:@"search"];
    if ((follow || search) && !isCurrentSnapshot(tab, lease, revision)) {
        reply(@{@"error": @"The page changed. Read it again before acting."});
        return;
    }
    NSString *script;
    NSDictionary *args;
    if (search) {
        script = request[@"script"];
        args = @{@"revision": revision, @"reference": request[@"reference"], @"query": request[@"query"]};
    } else if (follow) {
        script = @"const page = globalThis.orionBrowserSnapshot; const item = page?.references.get(reference); return page?.revision === revision && page.url === location.href && item?.anchor.isConnected && page.visible(item.anchor) && item.anchor.href === item.href ? item.href : null;";
        args = @{@"revision": revision, @"reference": request[@"reference"]};
    } else {
        script = @"scrollBy({top: direction * Math.max(120, innerHeight * 0.82), behavior: 'instant'}); return true;";
        args = @{@"direction": request[@"direction"]};
    }
    NSString *source = tab.URL.absoluteString;
    [tab callAsyncJavaScript:script arguments:args inFrame:nil inContentWorld:agentWorld completionHandler:^(id value, NSError *error) {
        if (![tab.lease isEqualToString:lease]) { reply(@{@"error": @"Rosie no longer controls this tab."}); return; }
        if (error || ![source isEqualToString:tab.URL.absoluteString]) {
            reply(@{@"error": @"The page changed. Read it again before acting."});
            return;
        }
        if (follow || search) {
            NSURL *destination = [value isKindOfClass:NSString.class] ? [NSURL URLWithString:value] : nil;
            if (!webURL(destination) || !isCurrentSnapshot(tab, lease, revision) || (search && !sameOrigin(tab.URL, destination))) {
                reply(@{@"error": search ? @"The site search changed or is unavailable." : @"The link moved or is no longer available."});
                return;
            }
            [tab loadRequest:[NSURLRequest requestWithURL:destination]];
        }
        tab.snapshotRevision = nil;
        reply(@{});
    }];
}

void orion_browser_request(void *host, const void *bytes, size_t length, void *context, BrowserReply callback) {
    NSData *data = [NSData dataWithBytes:bytes length:length];
    NSDictionary *request = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    __block BOOL returned = NO;
    BrowserResult reply = ^(NSDictionary *result) {
        if (returned) return;
        returned = YES;
        NSData *encoded = [NSJSONSerialization dataWithJSONObject:result options:0 error:nil];
        callback(context, encoded.bytes, encoded.length);
    };
    operate((__bridge WKWebView *)host, request, reply);
    if (!returned) dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 7 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        reply(@{@"error": @"The browser page took too long to respond."});
    });
}
