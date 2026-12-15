// Bridge for RobloxAuthTab.swift (Sign in with Roblox sheet, 2026-12-15).
#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(RobloxAuthTab, NSObject)
RCT_EXTERN_METHOD(open:(NSString *)url
                  callbackScheme:(NSString *)callbackScheme
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
@end
