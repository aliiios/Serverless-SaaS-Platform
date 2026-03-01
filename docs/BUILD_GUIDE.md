# Complete AWS Build Guide

This guide walks you through building the SSP platform from scratch using only the AWS Management Console.  
No Terraform, no CLI required — everything through the browser.

---

## Prerequisites

- An [AWS Account](https://aws.amazon.com/free/) (free tier is sufficient for development)
- A verified email address for SES notifications
- Basic familiarity with what Lambda and DynamoDB are

---

## Phase 1 — IAM Role for Lambda

All 6 Lambda functions share a single execution role with least-privilege permissions.

### Steps

1. **AWS Console → IAM → Roles → Create role**
2. Trusted entity type: **AWS service**
3. Use case: **Lambda** → click **Next**
4. Attach these managed policies:
   - `AmazonDynamoDBFullAccess`
   - `AmazonS3FullAccess`
   - `AmazonSESFullAccess`
   - `CloudWatchLogsFullAccess`
   - `AWSXRayDaemonWriteAccess`
5. Role name: `ssp-lambda-role`
6. Click **Create role**

> 💡 In production, replace the broad managed policies with scoped inline policies — see [docs/SECURITY.md](SECURITY.md) for least-privilege examples.

---

## Phase 2 — DynamoDB Tables

Create 4 tables. All use **On-demand** (pay-per-request) billing.

### Table 1: ssp-projects

| Setting | Value |
|---|---|
| Table name | `ssp-projects` |
| Partition key | `orgId` (String) |
| Sort key | `projectId` (String) |
| Capacity mode | On-demand |

### Table 2: ssp-tasks

| Setting | Value |
|---|---|
| Table name | `ssp-tasks` |
| Partition key | `projectId` (String) |
| Sort key | `taskId` (String) |
| Capacity mode | On-demand |

After creating the table, add a **Global Secondary Index**:
- **DynamoDB → ssp-tasks → Indexes → Create GSI**
- Index name: `orgId-createdAt-index`
- Partition key: `orgId` (String)
- Sort key: `createdAt` (String)
- Projection: All

### Table 3: ssp-organizations

| Setting | Value |
|---|---|
| Table name | `ssp-organizations` |
| Partition key | `orgId` (String) |
| Capacity mode | On-demand |

### Table 4: ssp-users

| Setting | Value |
|---|---|
| Table name | `ssp-users` |
| Partition key | `orgId` (String) |
| Sort key | `userId` (String) |
| Capacity mode | On-demand |

---

## Phase 3 — Lambda Functions

Create 6 functions. All use the same settings below.

### Common settings for all functions

| Setting | Value |
|---|---|
| Runtime | Node.js 20.x |
| Architecture | x86_64 |
| Execution role | Use existing → `ssp-lambda-role` |
| Timeout | 30 seconds |

> **Lambda → function → Configuration → General configuration → Edit → Timeout → 30 sec**

### Environment variables (same for all functions)

**Lambda → function → Configuration → Environment variables → Edit → Add variable**

| Key | Value |
|---|---|
| `PROJECTS_TABLE` | `ssp-projects` |
| `TASKS_TABLE` | `ssp-tasks` |
| `UPLOADS_BUCKET` | `your-uploads-bucket-name` |
| `SES_FROM_EMAIL` | `your-verified@email.com` |

### Create each function

| Function name | Source file | Route |
|---|---|---|
| `ssp-get-projects` | `lambda/ssp-get-projects/index.mjs` | GET /projects |
| `ssp-create-project` | `lambda/ssp-create-project/index.mjs` | POST /projects |
| `ssp-get-tasks` | `lambda/ssp-get-tasks/index.mjs` | GET /tasks |
| `ssp-create-task` | `lambda/ssp-create-task/index.mjs` | POST /tasks |
| `ssp-patch-task` | `lambda/ssp-patch-task/index.mjs` | PATCH /tasks/{taskId} |
| `ssp-get-upload-url` | `lambda/ssp-get-upload-url/index.mjs` | GET /files/upload |

For each:
1. **Lambda → Create function → Author from scratch**
2. Set the function name and Node.js 20.x runtime
3. Set execution role to `ssp-lambda-role`
4. Paste the code from the corresponding file in this repo
5. Click **Deploy**
6. Set the environment variables listed above
7. Set timeout to 30 seconds

---

## Phase 4 — API Gateway

### Create the REST API

1. **API Gateway → APIs → Create API**
2. Choose **REST API** (not HTTP API)
3. API name: `ssp-api`
4. Endpoint type: **Regional**
5. Click **Create API**

### Create the Cognito Authorizer

1. **Authorizers → Create Authorizer**
2. Name: `ssp-cognito-authorizer`
3. Type: **Cognito**
4. Cognito User Pool: select your user pool (created in Phase 5)
5. Token source: `Authorization`
6. Click **Create authorizer**

### Create resources and methods

#### /projects

1. **Resources → Actions → Create Resource**
   - Resource name: `projects`
   - Enable CORS: ✅

2. **GET method**
   - Integration: Lambda → `ssp-get-projects` → proxy integration ✅
   - Method Request → Authorization: `ssp-cognito-authorizer`

3. **POST method**
   - Integration: Lambda → `ssp-create-project` → proxy integration ✅
   - Method Request → Authorization: `ssp-cognito-authorizer`

#### /tasks

1. Create resource `tasks` with CORS enabled
2. **GET** → `ssp-get-tasks` → Cognito authorizer
3. **POST** → `ssp-create-task` → Cognito authorizer

#### /tasks/{taskId}

1. Under `/tasks`, create resource `{taskId}` (path parameter)
2. **PATCH** → `ssp-patch-task` → Cognito authorizer

#### /files/upload

1. Create resource `files`, then child resource `upload`
2. **GET** → `ssp-get-upload-url` → Cognito authorizer

### Deploy

1. **Actions → Deploy API**
2. Stage: **[New Stage]** → name: `dev`
3. Click **Deploy**
4. Copy the **Invoke URL** — you will need it for the frontend `CONFIG.apiBase`

---

## Phase 5 — Cognito User Pool

### Create the User Pool

1. **Cognito → User Pools → Create user pool**
2. Sign-in: **Email** ✅ → Next
3. Password policy: defaults are fine → Next
4. MFA: **No MFA** (for development) → Next
5. Self-service sign-up: **Enable** ✅
6. Required attributes: **email** ✅ → Next
7. Email: **Send email with Cognito** → Next
8. User pool name: `ssp-user-pool`
9. **Hosted UI**: Enable ✅
10. Cognito domain: choose a unique prefix (e.g. `ssp-auth-yourname`)
11. App type: **Public client** (no secret)
12. App client name: `ssp-web-client`
13. Allowed callback URL: `https://YOUR_CLOUDFRONT_DOMAIN/callback.html`
14. Allowed sign-out URL: `https://YOUR_CLOUDFRONT_DOMAIN/`
15. OAuth grant type: **Authorization code grant** ✅
16. Scopes: **email, openid, phone** ✅
17. Click **Create user pool**

### Add custom:orgId attribute

1. **User Pool → Sign-up experience → Custom attributes → Add custom attribute**
2. Name: `orgId`
3. Type: String
4. Mutable: ✅ Yes
5. **Save changes**

> ⚠️ **Important:** Create this attribute before any user signs up. JWT tokens cache attributes at login time — you cannot add a new attribute to an existing token without signing out and signing back in.

### Set orgId for a user

1. **User Pool → Users → click on a user**
2. **User attributes → Edit**
3. Set `custom:orgId` to your org identifier (e.g. `org_yourcompany`)
4. **Save**
5. User must sign out and sign back in for the new value to appear in their JWT

---

## Phase 6 — S3 Buckets

### Frontend Bucket

1. **S3 → Create bucket**
2. Name: `ssp-frontend-YOUR_NAME` (must be globally unique)
3. Region: `us-east-1` (or your preferred region)
4. **Block all public access: ✅** (CloudFront OAC handles access)
5. Create bucket

### Uploads Bucket

1. **S3 → Create bucket**
2. Name: `ssp-uploads-YOUR_NAME`
3. Region: same as frontend
4. **Block all public access: ✅**
5. Create bucket

6. After creation → **Permissions → CORS → Edit** and paste:

```json
[
  {
    "AllowedHeaders": ["*"],
    "AllowedMethods": ["GET", "PUT", "POST", "DELETE", "HEAD"],
    "AllowedOrigins": ["https://YOUR_CLOUDFRONT_DOMAIN"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3000
  }
]
```

---

## Phase 7 — CloudFront

### Create the Distribution

1. **CloudFront → Create distribution**
2. Origin domain: select your frontend S3 bucket
3. Origin access: **Origin access control (recommended)**
4. Create new OAC → name it `ssp-oac` → Create
5. Default root object: `index.html`
6. Viewer protocol: **Redirect HTTP to HTTPS**
7. **Create distribution**

### Update S3 Bucket Policy

After creating the distribution, CloudFront shows a banner with a bucket policy to copy.

1. Click **Copy policy**
2. Go to S3 → your frontend bucket → **Permissions → Bucket policy**
3. Paste the policy → **Save**

### Add Custom Error Pages

This prevents S3 from serving raw XML error pages when a URL has no `.html` extension.

1. **CloudFront → your distribution → Error pages → Create custom error response**

| Error code | Response code | Response page path |
|---|---|---|
| 403 | 200 | `/index.html` |
| 404 | 200 | `/index.html` |

---

## Phase 8 — Amazon SES

1. **SES → Verified identities → Create identity**
2. Type: **Email address**
3. Enter your email address → **Create identity**
4. Check your inbox and click the verification link
5. Status changes to **Verified**

> **Note:** By default SES runs in sandbox mode. You can only send to verified addresses. To send to anyone, request production access via **SES → Account dashboard → Request production access**.

---

## Phase 9 — Deploy Frontend

### Update CONFIG in frontend files

In `frontend/callback.html` and `frontend/app.html`, update the `CONFIG` object:

```javascript
const CONFIG = {
  region:        'us-east-1',
  userPoolId:    'YOUR_COGNITO_USER_POOL_ID',
  clientId:      'YOUR_COGNITO_APP_CLIENT_ID',
  cognitoDomain: 'https://YOUR_COGNITO_DOMAIN.auth.us-east-1.amazoncognito.com',
  redirectUri:   'https://YOUR_CLOUDFRONT_DOMAIN/callback.html',
  apiBase:       'https://YOUR_API_ID.execute-api.us-east-1.amazonaws.com/dev',
};
```

### Upload to S3

1. **S3 → your frontend bucket → Upload**
2. Upload these 3 files:
   - `frontend/index.html` (Content-Type: `text/html`)
   - `frontend/app.html` (Content-Type: `text/html`)
   - `frontend/callback.html` (Content-Type: `text/html`)

### Invalidate CloudFront Cache

1. **CloudFront → your distribution → Invalidations → Create invalidation**
2. Object paths: `/*`
3. Wait ~60 seconds

---

## Phase 10 — Testing

### Quick Test Sequence

1. Visit `https://YOUR_CLOUDFRONT_DOMAIN/`
2. Click **"Get started free"** → Cognito sign-up page appears
3. Sign up with your email → verify the code from email
4. Should redirect to `callback.html` then `app.html`
5. Open DevTools (F12) → Network tab → confirm `GET /projects` returns **200**

### If you see 401 errors

The most common cause: the frontend is sending `access_token` instead of `id_token`.

In `app.html`, confirm `initAuth()` reads:
```javascript
accessToken = localStorage.getItem('ssp_id_token');  // ✅ correct
// NOT:
// accessToken = localStorage.getItem('ssp_access_token');  // ❌ wrong
```

### Full test checklist

See [README.md#testing-checklist](../README.md#-testing-checklist) for the complete list.

---

## Configuration Reference

After completing all phases, your frontend CONFIG should look like this:

```javascript
const CONFIG = {
  region:        'YOUR_AWS_REGION',
  userPoolId:    'YOUR_COGNITO_USER_POOL_ID',       // e.g. us-east-1_XXXXXXXXX
  clientId:      'YOUR_COGNITO_APP_CLIENT_ID',      // e.g. 3abc...xyz
  cognitoDomain: 'https://YOUR_PREFIX.auth.YOUR_REGION.amazoncognito.com',
  redirectUri:   'https://YOUR_CLOUDFRONT.cloudfront.net/callback.html',
  apiBase:       'https://YOUR_API_ID.execute-api.YOUR_REGION.amazonaws.com/dev',
};
```

> 🔒 **Never commit real IDs to a public repository.** Use placeholders in committed code and set real values locally or via environment variables.
