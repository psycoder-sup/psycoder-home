// Lekon sign-in check: renders Cloudflare Turnstile and hands the token to the Lekon app.
//
// ─── Site key ────────────────────────────────────────────────────────────────
// The Turnstile site key is public. Create the widget in the Cloudflare dashboard
// (Turnstile → Add widget, hostname psycoder.dev, mode Managed) and paste its
// site key here. The secret key never goes in this repository: it goes only in
// Supabase → Authentication → Bot and Abuse Protection.
const LEKON_TURNSTILE_SITE_KEY = 'REPLACE_WITH_LEKON_TURNSTILE_SITE_KEY';
// ─────────────────────────────────────────────────────────────────────────────
//
// ─── Message contract with the app ───────────────────────────────────────────
// Page:     https://psycoder.dev/lekon/turnstile  (Workers static assets redirect
//           /lekon/turnstile.html there, so the web view ends up on this URL.)
// Handler:  window.webkit.messageHandlers.lekonTurnstile  (WKScriptMessageHandler)
// Messages: one JSON object per postMessage call, exactly one of these shapes:
//
//   { token: "<string>" }                Success. Pass it to Supabase as
//                                        captchaToken. Single use, valid for
//                                        5 minutes; use it right away.
//   { error: "expired" }                 A token posted earlier expired unused.
//                                        Discard it; reload the page for a new one.
//   { error: "timeout" }                 The person did not finish an interactive
//                                        challenge in time.
//   { error: "failed", code: "<string>" } Turnstile reported an error; code is
//                                        Turnstile's client-side error code.
//   { error: "unavailable" }             Turnstile's script could not load
//                                        (offline, blocked).
//   { error: "not-configured" }          The site key above is still the
//                                        placeholder.
//
// After any error the page does not retry by itself: the app shows the failure
// and reloads the page when the person tries again. Nothing else is ever posted.
// When the handler is missing (opened in a normal browser), the page says
// "Open this from Lekon", loads nothing from Cloudflare, and posts nothing.
// ─────────────────────────────────────────────────────────────────────────────

(function () {
  'use strict';

  const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  const PLACEHOLDER = 'REPLACE_WITH_LEKON_TURNSTILE_SITE_KEY';

  const handler =
    window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.lekonTurnstile;

  const status = document.getElementById('status');
  const widget = document.getElementById('widget');

  function say(text) {
    status.textContent = text;
  }

  function post(message) {
    handler.postMessage(message);
  }

  function fail(message, text) {
    say(text);
    post(message);
  }

  if (!handler) {
    document.getElementById('outside').hidden = false;
    widget.hidden = true;
    return;
  }

  if (!LEKON_TURNSTILE_SITE_KEY || LEKON_TURNSTILE_SITE_KEY === PLACEHOLDER) {
    fail({ error: 'not-configured' }, '확인 기능이 아직 설정되지 않았어요.');
    return;
  }

  function render() {
    say('잠시만요. 사람인지 확인하고 있어요.');
    window.turnstile.render(widget, {
      sitekey: LEKON_TURNSTILE_SITE_KEY,
      theme: 'auto',
      size: 'flexible',
      language: 'auto',
      retry: 'never',
      'refresh-expired': 'never',
      callback: function (token) {
        say('확인됐어요.');
        post({ token: token });
      },
      'expired-callback': function () {
        fail({ error: 'expired' }, '확인이 만료됐어요. 다시 시도해 주세요.');
      },
      'timeout-callback': function () {
        fail({ error: 'timeout' }, '시간이 지났어요. 다시 시도해 주세요.');
      },
      'error-callback': function (code) {
        fail({ error: 'failed', code: String(code) }, '확인에 실패했어요. 다시 시도해 주세요.');
        return true; // handled: Turnstile does not log it to the console
      },
    });
  }

  say('확인을 준비하고 있어요…');
  const script = document.createElement('script');
  script.src = TURNSTILE_SRC;
  script.async = true;
  script.onload = function () {
    if (window.turnstile) {
      render();
    } else {
      fail({ error: 'unavailable' }, '확인을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.');
    }
  };
  script.onerror = function () {
    fail({ error: 'unavailable' }, '확인을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.');
  };
  document.head.appendChild(script);
})();
