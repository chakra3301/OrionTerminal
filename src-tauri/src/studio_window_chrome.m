#import <AppKit/AppKit.h>
#import <objc/runtime.h>

// Keep the titled, miniaturizable NSWindow. Toggling Tauri decorations at
// runtime removes those style bits, which can break native window actions.
@interface OrionStudioWindowChrome : NSObject
@property(nonatomic) BOOL enabled;
@property(nonatomic) BOOL originalFullSize;
@property(nonatomic) BOOL originalTransparent;
@property(nonatomic) NSWindowTitleVisibility originalVisibility;
@property(nonatomic) NSTitlebarSeparatorStyle originalSeparator;
@property(nonatomic) NSUInteger originallyHiddenButtons;
@end

static const NSWindowButton buttons[] = { NSWindowCloseButton, NSWindowMiniaturizeButton, NSWindowZoomButton };

@implementation OrionStudioWindowChrome
- (void)apply:(NSWindow *)window {
    BOOL enabled = self.enabled;
    // macOS owns the style mask during fullscreen transitions.
    if (!(window.styleMask & NSWindowStyleMaskFullScreen)) {
        NSWindowStyleMask mask = window.styleMask;
        NSWindowStyleMask next = (enabled || self.originalFullSize)
            ? (mask | NSWindowStyleMaskFullSizeContentView)
            : (mask & ~NSWindowStyleMaskFullSizeContentView);
        if (next != mask) {
            // AppKit otherwise preserves the old *content* size when changing
            // this bit, shrinking/growing the actual window by the title bar.
            NSRect frame = window.frame;
            window.styleMask = next;
            if (!NSEqualRects(window.frame, frame)) {
                [window setFrame:frame display:YES];
            }
        }
    }
    window.titlebarAppearsTransparent = enabled || self.originalTransparent;
    window.titleVisibility = enabled ? NSWindowTitleHidden : self.originalVisibility;
    window.titlebarSeparatorStyle = enabled ? NSTitlebarSeparatorStyleNone : self.originalSeparator;
    for (NSUInteger i = 0; i < sizeof(buttons) / sizeof(buttons[0]); i++) {
        [window standardWindowButton:buttons[i]].hidden = enabled || (self.originallyHiddenButtons & (1 << i));
    }
}

- (void)fullscreenChanged:(NSNotification *)notification {
    // Reapply after Tao has restored the normal window's style mask.
    NSWindow *window = notification.object;
    dispatch_async(dispatch_get_main_queue(), ^{ [self apply:window]; });
}
@end

// Called on the AppKit main thread with the Studio window's borrowed pointer.
bool orion_studio_set_window_chrome(void *native_window, bool enabled) {
    NSWindow *window = (__bridge NSWindow *)native_window;
    if (!window) return false;
    static char key;
    OrionStudioWindowChrome *chrome = objc_getAssociatedObject(window, &key);
    if (!chrome) {
        chrome = [OrionStudioWindowChrome new];
        // Tauri's Visible title style may already use a full-size content
        // view (with an opaque title bar). Restore exactly what it created.
        chrome.originalFullSize = (window.styleMask & NSWindowStyleMaskFullSizeContentView) != 0;
        chrome.originalTransparent = window.titlebarAppearsTransparent;
        chrome.originalVisibility = window.titleVisibility;
        chrome.originalSeparator = window.titlebarSeparatorStyle;
        for (NSUInteger i = 0; i < sizeof(buttons) / sizeof(buttons[0]); i++) {
            if ([window standardWindowButton:buttons[i]].hidden) chrome.originallyHiddenButtons |= 1 << i;
        }
        objc_setAssociatedObject(window, &key, chrome, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
        NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
        [center addObserver:chrome selector:@selector(fullscreenChanged:)
                       name:NSWindowDidEnterFullScreenNotification object:window];
        [center addObserver:chrome selector:@selector(fullscreenChanged:)
                       name:NSWindowDidExitFullScreenNotification object:window];
    }
    if (chrome.enabled == enabled) return true;
    chrome.enabled = enabled;
    [chrome apply:window];
    return true;
}
