// CloudFront Function (viewer-request) — attach ONLY to the default (S3 web) behavior.
// Rewrites Angular deep links like /ops/login → /index.html without touching /api* etc.
function handler(event) {
  var request = event.request;
  var uri = request.uri;

  // Real files (JS/CSS/fonts/images) keep their path
  if (uri.indexOf('.') !== -1) {
    return request;
  }

  // Directory-style → index.html under that path (usually unused for Angular)
  if (uri.endsWith('/')) {
    request.uri = uri + 'index.html';
    return request;
  }

  // SPA client routes: /ops/login, /market, /shops/xyz, …
  request.uri = '/index.html';
  return request;
}
