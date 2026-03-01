# Architecture & Design Decisions

---

## Full Architecture Diagram

```
┌──────────────────────────────────────────────────────────────────────────┐
│                            USER'S BROWSER                                │
│                                                                          │
│   index.html            app.html              callback.html              │
│   (public landing)      (protected SPA)       (OAuth2 handler)          │
└──────────────┬──────────────────┬────────────────────┬───────────────────┘
               │                  │                    │
               └──────────────────┴────────────────────┘
                                  │  HTTPS
                                  ▼
┌──────────────────────────────────────────────────────────────────────────┐
│                      AWS CLOUDFRONT (CDN)                                │
│                                                                          │
│  • 450+ global edge locations                                            │
│  • HTTP → HTTPS redirect enforced                                        │
│  • Custom error pages (403/404 → index.html) for SPA routing            │
│  • Origin Access Control (OAC) — only CloudFront can read S3            │
└──────────┬───────────────────────────────────────────────────────────────┘
           │
     ┌─────┴──────────────────────────────────┐
     │                                        │
     ▼                                        ▼
┌────────────────────────┐      ┌─────────────────────────────────────────┐
│  S3 BUCKET             │      │  API GATEWAY (REST API)                 │
│  (Frontend)            │      │                                         │
│                        │      │  Routes:                                │
│  index.html            │      │  GET    /projects                       │
│  app.html              │      │  POST   /projects                       │
│  callback.html         │      │  GET    /tasks?projectId=X              │
│                        │      │  POST   /tasks                          │
│  Private — no public   │      │  PATCH  /tasks/{taskId}                 │
│  access. OAC only.     │      │  GET    /files/upload                   │
└────────────────────────┘      │                                         │
                                │  ┌────────────────────────────────────┐ │
                                │  │   COGNITO AUTHORIZER               │ │
                                │  │   Token source: Authorization      │ │
                                │  │   Validates id_token JWT           │ │
                                │  │   Rejects expired/tampered tokens  │ │
                                │  └──────────────┬─────────────────────┘ │
                                └─────────────────┼───────────────────────┘
                                                  │
                                ┌─────────────────┘
                                │
                                ▼
                    ┌─────────────────────────┐
                    │      AWS COGNITO        │
                    │                         │
                    │  User Pool              │
                    │  Hosted UI (OAuth2)     │
                    │  custom:orgId claim     │
                    │  Email verification     │
                    │  JWT id_token + refresh │
                    └─────────────────────────┘
                                │
                JWT validated ✓ │  Claims passed to Lambda
                                ▼
        ┌───────────────────────────────────────────────────┐
        │               AWS LAMBDA FUNCTIONS                │
        │                                                   │
        │  ssp-get-projects    ssp-create-project           │
        │  ssp-get-tasks       ssp-create-task              │
        │  ssp-patch-task      ssp-get-upload-url           │
        │                                                   │
        │  Runtime:    Node.js 20.x                         │
        │  Timeout:    30 seconds                           │
        │  Memory:     128 MB                               │
        │  Tracing:    AWS X-Ray                            │
        │  Role:       ssp-lambda-role (shared)             │
        └──────────────┬────────────────────────┬───────────┘
                       │                        │
                       ▼                        ▼
        ┌──────────────────────────┐  ┌──────────────────────────┐
        │  AWS DYNAMODB            │  │  S3 BUCKET (Uploads)     │
        │                          │  │                          │
        │  ssp-projects            │  │  uploads/{orgId}/...     │
        │    PK: orgId             │  │                          │
        │    SK: projectId         │  │  Pre-signed PUT URLs     │
        │                          │  │  Browser → S3 direct     │
        │  ssp-tasks               │  │  No Lambda middleman     │
        │    PK: projectId         │  │  5-minute URL expiry     │
        │    SK: taskId            │  │  Per-org path isolation  │
        │    GSI: orgId+createdAt  │  └──────────────────────────┘
        │                          │
        │  ssp-organizations       │              │
        │  ssp-users               │              ▼
        │                          │  ┌──────────────────────────┐
        │  On-demand capacity      │  │  AMAZON SES              │
        │  Encrypted at rest       │  │  Transactional email     │
        │  PITR recommended        │  │  Verified sender only    │
        └──────────────────────────┘  └──────────────────────────┘

Monitoring:  All Lambda → CloudWatch Logs (automatic, 14-day retention)
Alarms:      Lambda errors, API 4xx rate, API 5xx rate
Tracing:     AWS X-Ray enabled on all functions and API Gateway
```

---

## Authentication Flow — Step by Step

```
1.  User visits the landing page

2.  Clicks "Get started" — browser redirects to Cognito Hosted UI:
    /login?client_id=...&redirect_uri=.../callback.html
    &response_type=code&scope=email+openid+phone

3.  User signs up with email + password
    Cognito sends verification email
    User enters the verification code

4.  Cognito redirects to:
    https://YOUR_DOMAIN/callback.html?code=AUTHORIZATION_CODE

5.  callback.html exchanges the code:
    POST https://YOUR_COGNITO_DOMAIN/oauth2/token
    Body: grant_type=authorization_code
          client_id=YOUR_CLIENT_ID
          redirect_uri=YOUR_CALLBACK_URL
          code=AUTHORIZATION_CODE

6.  Cognito responds with:
    {
      id_token:      "eyJraW..."   ← USE THIS for API Gateway
      access_token:  "eyJraW..."   ← for AWS service calls (not used here)
      refresh_token: "eyJjdH..."   ← for renewing tokens
      expires_in:    3600
    }

7.  callback.html stores in localStorage:
    ssp_id_token      ← THE IMPORTANT ONE
    ssp_access_token
    ssp_refresh_token
    ssp_token_expiry
    ssp_user          ← decoded JWT payload: { sub, email, custom:orgId }

8.  Redirects to app.html

9.  app.html reads ssp_id_token from localStorage
    Sends as: Authorization: eyJraWQi...
    on every API call

10. API Gateway validates token, extracts claims, passes to Lambda

11. Lambda:
    const orgId = event.requestContext.authorizer.claims['custom:orgId']
    Uses orgId in ALL DynamoDB queries — tenant isolation guaranteed

⚠️  CRITICAL: Send id_token — not access_token — to API Gateway.
    id_token contains user claims. access_token does not.
```

---

## File Upload Flow — Step by Step

```
1.  User selects a file in the Files page

2.  Frontend:
    GET /files/upload?fileName=report.pdf&fileType=application/pdf
    Authorization: <id_token>

3.  Lambda generates a pre-signed URL:
    s3.getSignedUrl('putObject', {
      Bucket: process.env.UPLOADS_BUCKET,
      Key: `uploads/${orgId}/${Date.now()}_${fileName}`,
      ContentType: fileType,
      Expires: 300  // 5 minutes
    })

4.  Lambda returns:
    { uploadUrl: "https://s3.amazonaws.com/...?X-Amz-Signature=...", key: "..." }

5.  Frontend PUT the file directly to S3:
    fetch(uploadUrl, {
      method: 'PUT',
      body: file,
      headers: { 'Content-Type': file.type }
    })
    Note: NO Authorization header on this request — the URL is self-signed

6.  File stored at:
    s3://YOUR_UPLOADS_BUCKET/uploads/{orgId}/{timestamp}_{filename}

Benefits:
✅  Lambda never handles file bytes — no memory/timeout issues
✅  No 6MB Lambda payload limit
✅  No AWS credentials exposed to the browser
✅  Files scoped per org via path
✅  URL expires automatically after 5 minutes
```

---

## Multi-Tenant Security Model

Every piece of data is isolated by `orgId`:

```
DynamoDB ssp-projects:
  PK: orgId = "org_company_a"    ← tenant boundary
  SK: projectId = "proj_123"

DynamoDB ssp-tasks:
  PK: projectId = "proj_123"     ← scoped to a project
  Attribute: orgId = "org_company_a"  ← for GSI queries

S3 uploads:
  Key: uploads/org_company_a/filename  ← org-scoped path

JWT claim:
  custom:orgId = "org_company_a"    ← set in Cognito, verified by API Gateway
```

Lambda **always** reads `orgId` from verified JWT claims — never from the request body:

```javascript
// ✅ Secure — from verified JWT
const orgId = event.requestContext.authorizer.claims['custom:orgId'];

// ❌ Never do this — user can forge any value
// const orgId = JSON.parse(event.body).orgId;
```

---

## Technology Choices — Why Each Was Selected

| Decision | Alternative considered | Why this choice |
|---|---|---|
| **Lambda** over EC2 | EC2, ECS | No servers to manage, scales to zero, pay per request |
| **DynamoDB** over RDS | PostgreSQL on RDS | Serverless, no connections to manage, predictable latency |
| **Cognito** over custom auth | Auth0, Firebase Auth | Native AWS JWT validation, free tier, Hosted UI included |
| **CloudFront** over direct S3 | Direct S3 URL | HTTPS, global CDN, hides S3, custom error pages |
| **REST API** over HTTP API | HTTP API v2 | Cognito Authorizer support, per-method authorization |
| **id_token** over access_token | access_token | id_token contains user claims needed by Authorizer |
| **Pre-signed URLs** over Lambda upload | Stream through Lambda | No payload limit, Lambda not in critical path |
| **Vanilla HTML/JS** over React/Vue | React + Vite | Zero build tools, deploy is just S3 upload |
| **localStorage** over sessionStorage | sessionStorage | Persists across redirects and page navigations |

---

## Security Checklist

- ✅ S3 frontend bucket — no public access, OAC-protected
- ✅ S3 uploads bucket — no public access, pre-signed URLs only
- ✅ JWT validated on every request by Cognito Authorizer
- ✅ `orgId` from JWT only — user cannot forge their org
- ✅ Pre-signed upload URLs expire after 5 minutes
- ✅ HTTPS everywhere — CloudFront enforces redirect
- ✅ No AWS credentials in frontend code
- ✅ CORS headers restrict cross-origin access
- ✅ Lambda has scoped IAM policy — not admin access
- ⬜ Enable MFA in Cognito for production
- ⬜ Enable DynamoDB PITR for production
- ⬜ Set up CloudWatch alarms for error thresholds
- ⬜ Request SES production access before going live
