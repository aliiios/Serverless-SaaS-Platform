# Troubleshooting Guide

Solutions to every error encountered while building and running SSP.

---

## Authentication Issues

### "Invalid request" on Cognito login page

**Cause:** The `redirect_uri` in your login URL does not exactly match the Allowed Callback URL registered in the Cognito App Client.

**Fix:**
1. **Cognito → User Pools → your pool → App integration → your app client → Edit**
2. Check the **Allowed callback URLs** field — it must be byte-for-byte identical to the `redirect_uri` in your frontend `CONFIG`
3. Common mismatch: `/callback` vs `/callback.html` — even this breaks it
4. Save → CloudFront invalidate `/*` → test again

---

### App loads for 3 seconds then redirects back to Cognito

**Cause:** An API call returns 401 → the `apiCall()` function calls `localStorage.clear()` → tokens are deleted → the auth guard shows → user is sent back to login. Infinite loop.

**Diagnosis:** Open DevTools (F12) → Network tab → look for red 401 requests happening right after app.html loads.

**Fix:** Change the 401 handler to NOT clear storage:
```javascript
// In apiCall() — replace the 401 handler:
if (res.status === 401) {
  console.warn('401 on', endpoint, '— continuing without data');
  return { projects: [], tasks: [], Items: [] };
}
```
This keeps the app open so you can diagnose the real cause of the 401.

---

### API always returns 401 (even with a valid user)

**Cause:** The frontend is sending `access_token` but API Gateway Cognito Authorizer requires the `id_token`.

**Fix:** In `app.html`, find `initAuth()` and confirm it reads:
```javascript
// ✅ Correct
accessToken = localStorage.getItem('ssp_id_token');

// ❌ Wrong — this will always cause 401
// accessToken = localStorage.getItem('ssp_access_token');
```

**Why:** The `id_token` contains user claims including `email` and `custom:orgId`. The `access_token` is for calling AWS services directly and does not contain these claims.

---

### `custom:orgId` is null in the JWT token

**Cause:** The `custom:orgId` attribute was set on the user after their initial sign-in. Cognito embeds user attributes into the JWT at login time. Changing the attribute later does not update existing tokens.

**Fix — force a completely fresh token:**

1. First confirm the attribute is set:
   - Cognito → Users → click your user → User attributes → check `custom:orgId` has a value

2. Destroy the Cognito server-side session by visiting:
   ```
   https://YOUR_COGNITO_DOMAIN/logout?client_id=YOUR_CLIENT_ID&logout_uri=https://YOUR_CLOUDFRONT_DOMAIN/
   ```

3. Clear all browser storage:
   - DevTools → Application → Local Storage → Clear
   - DevTools → Application → Session Storage → Clear
   - DevTools → Application → Cookies → Clear both your domain and the Cognito domain

4. Sign in fresh — the new JWT will contain `custom:orgId`

5. Verify in DevTools console:
   ```javascript
   const token = localStorage.getItem('ssp_id_token');
   const payload = JSON.parse(atob(token.split('.')[1]));
   console.log(payload['custom:orgId']); // should print your orgId value
   ```

---

### S3 XML AccessDenied error appears at the callback URL

**Cause:** Cognito redirects to `/callback` but the file in S3 is named `callback.html`. S3 cannot find an object called `callback` and returns an XML 403 error.

**Fix Option A (recommended):** Use `/callback.html` everywhere:
- Update Cognito Allowed Callback URL to `.../callback.html`
- Update `redirectUri` in `CONFIG` to `.../callback.html`
- Re-upload files, invalidate CloudFront

**Fix Option B:** Add CloudFront custom error pages:
- CloudFront → Error pages → Create
- 403 → `/index.html` → response 200
- 404 → `/index.html` → response 200

---

## API / Lambda Issues

### GET /tasks returns 400 "projectId query parameter is required"

**Cause:** The `ssp-get-tasks` Lambda requires `projectId` as a query parameter. Calling `/tasks` without it fails immediately.

**Fix:** Always pass `projectId`:
```javascript
// ✅ Correct
const data = await apiCall(`/tasks?projectId=${encodeURIComponent(proj.projectId)}`);

// ❌ Wrong — Lambda returns 400
const data = await apiCall('/tasks');
```

To load all tasks, loop through your projects and call the endpoint once per project.

---

### POST /projects or POST /tasks returns 500

**Cause:** The request body is missing required fields or uses wrong field names.

**Diagnosis:** Go to **Lambda → your function → Monitor → View CloudWatch logs** — find the error line with the exact message.

**Common fixes:**
- Lambda expects `status: 'open'` — not `'todo'` or `'pending'`
- Lambda needs `projectId` in the body for POST /tasks
- Lambda ignores `orgId` from the request body — it reads it from the JWT only

---

### CORS error in the browser console

**Cause:** API Gateway CORS not configured, or Lambda is not returning CORS headers in its response.

**Fix 1 — Lambda response must include headers:**
```javascript
// Every Lambda return statement must include these headers
return {
  statusCode: 200,
  headers: {
    'Access-Control-Allow-Origin':  '*',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS'
  },
  body: JSON.stringify(data)
};
```

**Fix 2 — API Gateway CORS:**
- Resources → your resource → Actions → **Enable CORS** → Deploy

---

## File Upload Issues

### File upload fails — "No upload URL returned from API"

**Cause:** The `ssp-get-upload-url` Lambda returned null or an error.

**Checklist:**
1. Lambda has `AmazonS3FullAccess` on its IAM role
2. `UPLOADS_BUCKET` environment variable is set to your actual bucket name
3. S3 bucket exists and is in the same region as Lambda
4. S3 bucket CORS configuration allows `PUT` from your CloudFront domain

---

### Pre-signed URL returns 403

**Cause:** The `Content-Type` in the PUT request doesn't match the `fileType` used when generating the URL, OR the URL expired (5-minute window).

**Fix:**
```javascript
// The Content-Type header MUST match the fileType param used when requesting the URL
await fetch(uploadUrl, {
  method: 'PUT',
  body: file,
  headers: { 'Content-Type': file.type }  // Must match fileType query param
});
```

---

## CloudFront Issues

### CloudFront shows an old version after you uploaded new files

**Cause:** CloudFront caches objects aggressively. Uploading new files to S3 does not invalidate the cache.

**Fix:** Always create an invalidation after uploading:
```bash
aws cloudfront create-invalidation \
  --distribution-id YOUR_DIST_ID \
  --paths "/*"
```

Or via Console: **CloudFront → your distribution → Invalidations → Create → `/*`**

Wait ~60 seconds before testing.

---

### favicon.ico returns 403

**Cause:** No `favicon.ico` exists in your S3 bucket. Harmless — just add one or ignore it.

---

## DynamoDB Issues

### Query returns empty results even though data was created

**Cause:** The `orgId` used when creating items doesn't match the `orgId` in the current user's JWT.

**Diagnosis:**
1. DevTools console:
   ```javascript
   JSON.parse(localStorage.getItem('ssp_user'))
   // Check the orgId field
   ```
2. Compare with the `orgId` attribute of existing items:
   - DynamoDB → Tables → ssp-projects → **Explore items**

They must be identical. If not, the user's `custom:orgId` attribute was changed after items were created with the old value.

---

## General Debugging Tips

### Decode your JWT in the browser

```javascript
const token = localStorage.getItem('ssp_id_token');
if (token) {
  const payload = JSON.parse(atob(token.split('.')[1]));
  console.log('JWT payload:', payload);
  console.log('orgId:', payload['custom:orgId']);
  console.log('email:', payload.email);
  console.log('expires:', new Date(payload.exp * 1000));
}
```

### Check CloudWatch Logs for Lambda errors

1. **Lambda → your function → Monitor → View CloudWatch logs**
2. Open the most recent log stream
3. Look for `ERROR` lines — they show the full error message and stack trace

### Test a Lambda directly without API Gateway

**Lambda → Test tab** → create a test event matching your request shape:
```json
{
  "httpMethod": "GET",
  "path": "/projects",
  "headers": { "Authorization": "your-id-token-here" },
  "requestContext": {
    "authorizer": {
      "claims": {
        "custom:orgId": "org_yourcompany",
        "email": "your@email.com",
        "sub": "your-cognito-sub"
      }
    }
  },
  "queryStringParameters": null,
  "body": null
}
```
