// Lekon email confirmation landing (/lekon/email-confirmed/).
//
// Supabase sends people here after they open the confirmation link in their email. It puts the
// outcome in the URL: on success a fragment with a session (#access_token=...&refresh_token=...
// &type=signup), on failure an error (#error=...&error_code=otp_expired&error_description=...),
// sometimes in the query string instead. This page only needs to know which of the two it got.
//
// The session is not used here: the person signs in again from the app. So this script never
// reads the tokens out, displays, stores, logs or sends them. It runs before the rest of the
// page, takes the fragment and query out of the address bar and history entry right away, and
// keeps only a yes/no for "was there an error".
(function () {
  var failed = false;
  try {
    var hash = new URLSearchParams(location.hash.replace(/^#/, ''));
    var query = new URLSearchParams(location.search);
    failed = hash.has('error') || hash.has('error_code') || query.has('error') || query.has('error_code');
  } catch (e) {
    // Nothing to do: the page falls back to the confirmed message.
  }
  if (location.hash || location.search) {
    try {
      history.replaceState(null, '', location.pathname);
    } catch (e) {
      // Leave the URL as is; nothing reads it.
    }
  }
  if (failed) document.documentElement.setAttribute('data-confirm', 'error');
})();
