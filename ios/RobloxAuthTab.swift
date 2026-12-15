import Foundation
import UIKit
import AuthenticationServices

/// Sign in with Roblox (2026-12-15): Roblox's login page in Apple's sign-in
/// sheet (ASWebAuthenticationSession) over the app instead of switching to
/// Safari. It shares Safari's Roblox login. When the page goes to
/// <callbackScheme>://roblox-login?code=… the sheet closes and the promise
/// resolves with that URL (null if the player closed the sheet); JS
/// (Helper/robloxLink.js) finishes the sign-in.
@objc(RobloxAuthTab)
class RobloxAuthTab: NSObject, ASWebAuthenticationPresentationContextProviding {
  private var session: ASWebAuthenticationSession?

  @objc static func requiresMainQueueSetup() -> Bool { false }

  @objc(open:callbackScheme:resolver:rejecter:)
  func open(_ url: String, callbackScheme: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.main.async {
      guard let target = URL(string: url) else { reject("bad_url", "Bad URL", nil); return }
      let s = ASWebAuthenticationSession(url: target, callbackURLScheme: callbackScheme) { [weak self] callback, _ in
        self?.session = nil
        resolve(callback?.absoluteString)
      }
      s.presentationContextProvider = self
      s.prefersEphemeralWebBrowserSession = false
      self.session = s
      if !s.start() {
        self.session = nil
        reject("start_failed", "Could not open the sign-in sheet", nil)
      }
    }
  }

  func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
    let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap { $0.windows }
    return windows.first(where: { $0.isKeyWindow }) ?? windows.first ?? ASPresentationAnchor()
  }
}
