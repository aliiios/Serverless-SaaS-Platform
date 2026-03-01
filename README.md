<div align="center">

# ⚡ SSP — Serverless Business Platform

**A production-ready, multi-tenant SaaS platform built entirely on AWS.**  
No EC2. No servers. No Terraform. Pure serverless.

[![AWS Serverless](https://img.shields.io/badge/AWS-Serverless-FF9900?style=for-the-badge&logo=amazon-aws&logoColor=white)](https://aws.amazon.com)
[![Node.js](https://img.shields.io/badge/Node.js-20.x-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org)
[![DynamoDB](https://img.shields.io/badge/DynamoDB-On--Demand-4053D6?style=for-the-badge&logo=amazon-dynamodb&logoColor=white)](https://aws.amazon.com/dynamodb)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)](LICENSE)
[![Status](https://img.shields.io/badge/Status-Live-brightgreen?style=for-the-badge)]()

<br/>

*Manage projects, tasks, teams, and files — powered by Lambda, DynamoDB, Cognito, and CloudFront.*

</div>

---

## 📋 Table of Contents

- [Overview](#-overview)
- [Live Demo](#-live-demo)
- [Architecture](#-architecture)
- [Tech Stack](#-tech-stack)
- [Project Structure](#-project-structure)
- [Getting Started](#-getting-started)
- [Authentication Flow](#-authentication-flow)
- [File Upload Flow](#-file-upload-flow)
- [API Reference](#-api-reference)
- [Deployment](#-deployment)
- [Environment Setup](#-environment-setup)
- [Testing Checklist](#-testing-checklist)
- [Cost Estimate](#-cost-estimate)
- [Documentation](#-documentation)
- [License](#-license)

---

## 🎯 Overview

SSP is a cloud-native web platform for small teams and organizations to collaborate on:

| Feature | Description |
|---|---|
| 📁 **Projects** | Create and track projects with status, color coding, and progress |
| ✅ **Tasks** | Kanban board with drag-and-drop (To Do / In Progress / Done) |
| 👥 **Team** | Invite members, assign roles, manage access |
| 📂 **Files** | Upload files directly to S3 via secure pre-signed URLs |
| 🔔 **Notifications** | Activity feed with real-time status updates |
| 📊 **Dashboard** | Stats, charts, and project overview |

**Key design principles:**
- **Zero servers** — Lambda + DynamoDB + S3, nothing to provision or patch
- **Multi-tenant** — each organization is fully isolated by `orgId` extracted from JWT
- **No build tools** — pure HTML/CSS/JS frontend, no npm, no webpack, no CI required for frontend
- **Secure by default** — private S3, CloudFront OAC, Cognito JWT on every request

---

## 🌐 Live Demo

> Deploy your own instance by following the [Getting Started](#-getting-started) guide.  
> A live demo URL will appear here once you deploy.

After deploying, update this section with your CloudFront URL.

---

## 🏗 Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│                         User's Browser                           │
│          index.html       app.html        callback.html          │
└──────────────┬────────────────┬────────────────┬─────────────────┘
               │                │                │
               └────────────────┴────────────────┘
                                │
                                ▼
┌──────────────────────────────────────────────────────────────────┐
│                    AWS CloudFront (CDN)                          │
│   • Global edge locations    • HTTPS enforced                    │
│   • Custom error pages       • Origin Access Control (OAC)      │
└──────────┬───────────────────────────────────────────────────────┘
           │
     ┌─────┴──────────────────────────────┐
     │                                    │
     ▼                                    ▼
┌──────────────────┐          ┌─────────────────────────────────────┐
│  S3 (Frontend)   │          │  API Gateway — REST API              │
│  Private bucket  │          │                                     │
│  index.html      │          │  GET    /projects                   │
│  app.html        │          │  POST   /projects                   │
│  callback.html   │          │  GET    /tasks?projectId=X          │
│                  │          │  POST   /tasks                      │
│  OAC — only      │          │  PATCH  /tasks/{taskId}             │
│  CloudFront      │          │  GET    /files/upload               │
│  can read        │          │                                     │
└──────────────────┘          │  ┌──────────────────────────────┐   │
                              │  │  Cognito Authorizer          │   │
                              │  │  Validates id_token JWT      │   │
                              │  │  Extracts custom:orgId       │   │
                              │  └──────────────┬───────────────┘   │
                              └─────────────────┼───────────────────┘
                                                │
                              ┌─────────────────┘
                              │
                              ▼
                ┌─────────────────────────┐
                │     AWS Cognito         │
                │  User Pool + Hosted UI  │
                │  JWT id_token auth      │
                │  custom:orgId claim     │
                │  Email verification     │
                └─────────────────────────┘
                              │
              JWT validated ✓ │
                              ▼
        ┌─────────────────────────────────────────────┐
        │           AWS Lambda Functions              │
        │                                             │
        │  ssp-get-projects    ssp-create-project     │
        │  ssp-get-tasks       ssp-create-task        │
        │  ssp-patch-task      ssp-get-upload-url     │
        │                                             │
        │  Runtime: Node.js 20.x  |  Timeout: 30s    │
        └─────────────┬──────────────────┬────────────┘
                      │                  │
                      ▼                  ▼
        ┌─────────────────────┐  ┌────────────────────────┐
        │  AWS DynamoDB       │  │  S3 (Uploads Bucket)   │
        │                     │  │                        │
        │  ssp-projects       │  │  uploads/{orgId}/...   │
        │  ssp-tasks (+ GSI)  │  │  Pre-signed PUT URLs   │
        │  ssp-organizations  │  │  Browser → S3 direct   │
        │  ssp-users          │  │                        │
        │  On-demand capacity │  │  No Lambda middleman   │
        │  Encrypted at rest  │  └────────────────────────┘
        └─────────────────────┘
                      │
                      ▼
        ┌─────────────────────────┐
        │     Amazon SES          │
        │  Transactional email    │
        │  Verified sender        │
        └─────────────────────────┘

Monitoring: CloudWatch Logs + Alarms + X-Ray on all Lambdas
```

---

## 🛠 Tech Stack

| Layer | Service | Purpose |
|---|---|---|
| **CDN** | AWS CloudFront | Global content delivery, HTTPS enforcement |
| **Frontend Hosting** | Amazon S3 | Static file hosting (private, OAC-protected) |
| **Auth** | Amazon Cognito | User management, JWT tokens, Hosted UI |
| **API** | AWS API Gateway | REST API with Cognito Authorizer |
| **Compute** | AWS Lambda × 6 | Serverless business logic (Node.js 20.x) |
| **Database** | Amazon DynamoDB | NoSQL, on-demand capacity, GSI |
| **File Storage** | Amazon S3 | User uploads via pre-signed URLs |
| **Email** | Amazon SES | Transactional notifications |
| **Monitoring** | Amazon CloudWatch | Logs, alarms, metrics |
| **Tracing** | AWS X-Ray | Request tracing across Lambda + API Gateway |
| **IAM** | AWS IAM | Least-privilege role for all Lambda functions |

---

## 📁 Project Structure

```
ssp-platform/
│
├── README.md                          ← You are here
├── CHANGELOG.md                       ← Build log — every decision and bug fix
├── LICENSE
│
├── frontend/
│   ├── index.html                     ← Landing page (public)
│   ├── app.html                       ← Main SPA — dashboard, projects, tasks
│   └── callback.html                  ← Cognito OAuth2 code exchange handler
│
├── lambda/
│   ├── ssp-get-projects/
│   │   └── index.mjs                  ← GET /projects
│   ├── ssp-create-project/
│   │   └── index.mjs                  ← POST /projects
│   ├── ssp-get-tasks/
│   │   └── index.mjs                  ← GET /tasks?projectId=X
│   ├── ssp-create-task/
│   │   └── index.mjs                  ← POST /tasks
│   ├── ssp-patch-task/
│   │   └── index.mjs                  ← PATCH /tasks/{taskId}
│   └── ssp-get-upload-url/
│       └── index.mjs                  ← GET /files/upload (S3 pre-signed URL)
│
├── docs/
│   ├── BUILD_GUIDE.md                 ← Complete AWS setup from scratch
│   ├── API_REFERENCE.md               ← All endpoints with request/response examples
│   ├── DYNAMODB_SCHEMA.md             ← Table schemas and access patterns
│   └── TROUBLESHOOTING.md             ← Common errors and exact fixes
│
├── architecture/
│   └── diagram.md                     ← Detailed architecture + auth/upload flows
│
├── infrastructure/
│   └── template.yaml                  ← AWS SAM / CloudFormation template
│
└── .github/
    └── workflows/
        └── deploy.yml                 ← GitHub Actions — auto-deploy to AWS
```

---

## 🚀 Getting Started

### Prerequisites

- AWS Account ([free tier](https://aws.amazon.com/free/) works for development)
- A domain or CloudFront URL for your Cognito callback
- An email address to verify with SES

### Quick Start

**1. Clone this repository**

```bash
git clone https://github.com/YOUR_USERNAME/ssp-platform.git
cd ssp-platform
```

**2. Follow the build guide**

See **[docs/BUILD_GUIDE.md](docs/BUILD_GUIDE.md)** for the complete, phase-by-phase AWS setup:

| Phase | What you build |
|---|---|
| 1 | IAM Role for Lambda |
| 2 | DynamoDB Tables (4 tables) |
| 3 | Lambda Functions (6 functions) |
| 4 | API Gateway (REST + Cognito Authorizer) |
| 5 | Cognito User Pool + Hosted UI |
| 6 | S3 Buckets (frontend + uploads) |
| 7 | CloudFront Distribution + OAC |
| 8 | Amazon SES email verification |
| 9 | Deploy frontend to S3 |
| 10 | End-to-end testing |

**3. Configure your environment**

After creating your AWS resources, update the `CONFIG` object in `frontend/app.html` and `frontend/callback.html`:

```javascript
const CONFIG = {
  region:        'us-east-1',
  userPoolId:    'YOUR_COGNITO_USER_POOL_ID',
  clientId:      'YOUR_COGNITO_APP_CLIENT_ID',
  cognitoDomain: 'https://YOUR_DOMAIN.auth.us-east-1.amazoncognito.com',
  redirectUri:   'https://YOUR_CLOUDFRONT_DOMAIN/callback.html',
  apiBase:       'https://YOUR_API_ID.execute-api.us-east-1.amazonaws.com/dev',
};
```

**4. Deploy**

```bash
# Upload frontend to S3
aws s3 cp frontend/index.html    s3://YOUR_FRONTEND_BUCKET/ --content-type "text/html"
aws s3 cp frontend/app.html      s3://YOUR_FRONTEND_BUCKET/ --content-type "text/html"
aws s3 cp frontend/callback.html s3://YOUR_FRONTEND_BUCKET/ --content-type "text/html"

# Invalidate CloudFront cache
aws cloudfront create-invalidation --distribution-id YOUR_DIST_ID --paths "/*"
```

---

## 🔐 Authentication Flow

```
1.  User visits index.html
2.  Clicks "Get started" → Cognito Hosted UI opens
3.  User signs up with email + password
4.  Cognito sends verification email
5.  User verifies → Cognito redirects to callback.html?code=XXXX
6.  callback.html exchanges code with Cognito /oauth2/token
7.  Receives: { id_token, access_token, refresh_token }
8.  Stores id_token in localStorage
9.  Redirects to app.html
10. app.html sends id_token as Authorization header on every API call
11. API Gateway Cognito Authorizer validates signature + expiry
12. Lambda reads custom:orgId from JWT claims → scopes all DB queries
```

> ⚠️ **Critical:** Always send the `id_token`, not the `access_token`.  
> API Gateway Cognito Authorizer requires the id_token because it contains user claims (`email`, `custom:orgId`).

---

## 📤 File Upload Flow

```
1.  User selects file in the Files page
2.  Frontend calls GET /files/upload?fileName=X&fileType=Y
3.  Lambda generates a pre-signed S3 PUT URL (expires in 5 minutes)
4.  Frontend PUTs the file directly to S3 using the pre-signed URL
5.  File is stored at: uploads/{orgId}/{timestamp}_{filename}
```

**Why pre-signed URLs?**
- Lambda has a 6MB payload limit — pre-signed URLs bypass this entirely
- Files go browser → S3 directly, no Lambda middleman
- URLs are scoped per-org and expire automatically
- No AWS credentials are exposed to the browser

---

## 📖 API Reference

Full documentation: **[docs/API_REFERENCE.md](docs/API_REFERENCE.md)**

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/projects` | List all projects for the org |
| `POST` | `/projects` | Create a new project |
| `GET` | `/tasks?projectId=X` | List tasks for a project |
| `POST` | `/tasks` | Create a new task |
| `PATCH` | `/tasks/{taskId}` | Update task status / fields |
| `GET` | `/files/upload` | Get S3 pre-signed upload URL |

All endpoints require `Authorization: <id_token>` header.

---

## 🚢 Deployment

### Manual deployment

```bash
# Deploy a single Lambda function
cd lambda/ssp-get-projects
zip -r function.zip .
aws lambda update-function-code \
  --function-name ssp-get-projects \
  --zip-file fileb://function.zip
```

### Automated deployment (GitHub Actions)

Set these secrets in your GitHub repository  
(**Settings → Secrets and variables → Actions**):

| Secret | Where to find it |
|---|---|
| `AWS_ACCESS_KEY_ID` | IAM → Users → your user → Security credentials |
| `AWS_SECRET_ACCESS_KEY` | Same (only shown once when created) |
| `CLOUDFRONT_DISTRIBUTION_ID` | CloudFront console |
| `FRONTEND_BUCKET_NAME` | S3 console |

Every push to `main` will automatically deploy all Lambdas + frontend.

---

## ⚙️ Environment Setup

All Lambda functions use these environment variables  
(set in Lambda → Configuration → Environment variables):

| Variable | Value | Description |
|---|---|---|
| `PROJECTS_TABLE` | `ssp-projects` | DynamoDB projects table name |
| `TASKS_TABLE` | `ssp-tasks` | DynamoDB tasks table name |
| `UPLOADS_BUCKET` | `your-uploads-bucket-name` | S3 uploads bucket name |
| `SES_FROM_EMAIL` | `your-verified@email.com` | Verified SES sender address |

---

## ✅ Testing Checklist

- [ ] Landing page loads at your CloudFront URL
- [ ] "Get started free" opens Cognito Hosted UI
- [ ] Sign up sends a verification email
- [ ] After verification, redirects to `callback.html` then `app.html`
- [ ] `app.html` stays open (no redirect loop)
- [ ] `GET /projects` returns 200 in DevTools Network tab
- [ ] Create project → appears in Projects grid
- [ ] Create task → appears in Kanban To Do column
- [ ] Drag task to In Progress → card moves
- [ ] Upload a file → appears in Files page
- [ ] Sign out → returns to landing page

---

## 💰 Cost Estimate

| Service | Free Tier Limit | Estimated Cost |
|---|---|---|
| AWS Lambda | 1M requests / month | **$0** |
| Amazon DynamoDB | 25 GB storage, 200M requests | **$0** |
| Amazon S3 | 5 GB storage, 20K GET requests | **$0** |
| AWS CloudFront | 1 TB transfer, 10M requests | **$0** |
| Amazon Cognito | 50,000 MAUs | **$0** |
| AWS API Gateway | 1M calls / month | **$0** |
| Amazon SES | 62,000 emails (from Lambda) | **~$0.10 / 1000** |

**Total at development scale: ~$0 / month**

---

## 📚 Documentation

| Document | Description |
|---|---|
| [docs/BUILD_GUIDE.md](docs/BUILD_GUIDE.md) | Complete step-by-step AWS Console setup |
| [docs/API_REFERENCE.md](docs/API_REFERENCE.md) | All API endpoints with examples |
| [docs/DYNAMODB_SCHEMA.md](docs/DYNAMODB_SCHEMA.md) | Table schemas and access patterns |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Common errors and exact fixes |
| [architecture/diagram.md](architecture/diagram.md) | Architecture diagram + design decisions |
| [CHANGELOG.md](CHANGELOG.md) | Full build log — every decision and bug |

---

## 📄 License

MIT — free to use, modify, and deploy.  
See [LICENSE](LICENSE) for full terms.

---

<div align="center">

Built with ☁️ on AWS Serverless

</div>
