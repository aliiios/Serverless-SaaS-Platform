# API Reference

**Base URL:** `https://YOUR_API_ID.execute-api.YOUR_REGION.amazonaws.com/dev`

All endpoints require an `Authorization` header containing the Cognito **id_token**.

```
Authorization: eyJraWQiOiJ...
```

> ⚠️ Always send the **id_token**, not the access_token.  
> API Gateway Cognito Authorizer requires the id_token because it contains user claims.

---

## Authentication

All requests must include the JWT id_token in the `Authorization` header.  
The token is validated by the API Gateway Cognito Authorizer before reaching Lambda.  
Lambda extracts `custom:orgId` from the verified JWT claims for multi-tenant data isolation.

---

## Endpoints

### GET /projects

Returns all projects for the authenticated user's organization.

**Request**
```http
GET /projects
Authorization: <id_token>
```

**Response 200**
```json
{
  "projects": [
    {
      "orgId": "org_yourcompany",
      "projectId": "proj_1709123456789",
      "name": "Website Redesign",
      "description": "Redesign the company website",
      "color": "#4f6ef7",
      "status": "active",
      "progress": 72,
      "dueDate": "2026-04-15",
      "createdBy": "user@example.com",
      "createdAt": "2026-02-28T10:00:00.000Z"
    }
  ],
  "count": 1
}
```

**Error responses**
- `401` — Missing or invalid token
- `500` — DynamoDB error (check CloudWatch logs)

---

### POST /projects

Creates a new project.

**Request**
```http
POST /projects
Authorization: <id_token>
Content-Type: application/json
```

```json
{
  "name": "Website Redesign",
  "description": "Redesign the company website",
  "color": "#4f6ef7",
  "dueDate": "2026-04-15",
  "status": "active"
}
```

**Required fields:** `name`  
**Optional fields:** `description`, `color`, `dueDate`, `status`

**Response 201**
```json
{
  "project": {
    "orgId": "org_yourcompany",
    "projectId": "proj_1709123456789",
    "name": "Website Redesign",
    "createdAt": "2026-02-28T10:00:00.000Z"
  },
  "message": "Project created successfully"
}
```

---

### GET /tasks

Returns tasks for a specific project.

**Request**
```http
GET /tasks?projectId=proj_1709123456789
Authorization: <id_token>
```

**Query Parameters**

| Parameter | Required | Description |
|---|---|---|
| `projectId` | ✅ **Yes** | The project to fetch tasks for |
| `status` | No | Filter: `open`, `in_progress`, `done` |
| `assigneeId` | No | Filter by Cognito sub of assignee |

> ⚠️ `projectId` is required. The Lambda will return `400` without it.  
> To get all tasks across all projects, call this endpoint once per project.

**Response 200**
```json
{
  "tasks": [
    {
      "projectId": "proj_1709123456789",
      "taskId": "task_1709123456789",
      "title": "Design homepage mockups",
      "description": "Create wireframes and high-fidelity mockups",
      "status": "in_progress",
      "priority": "high",
      "dueDate": "2026-03-10",
      "assigneeId": "cognito-sub-uuid-here",
      "createdBy": "user@example.com",
      "createdAt": "2026-02-28T10:00:00.000Z"
    }
  ],
  "count": 1,
  "projectId": "proj_1709123456789"
}
```

**Error responses**
- `400` — Missing `projectId` parameter
- `401` — Invalid token
- `500` — DynamoDB error

---

### POST /tasks

Creates a new task.

**Request**
```http
POST /tasks
Authorization: <id_token>
Content-Type: application/json
```

```json
{
  "title": "Design homepage mockups",
  "description": "Create wireframes and high-fidelity mockups",
  "projectId": "proj_1709123456789",
  "priority": "high",
  "dueDate": "2026-03-10",
  "assigneeId": "cognito-sub-uuid-here"
}
```

**Required fields:** `title`, `projectId`  
**Optional fields:** `description`, `priority` (default: `medium`), `dueDate`, `assigneeId`  
**Auto-set by Lambda:** `taskId`, `orgId`, `status` (defaults to `open`), `createdAt`, `createdBy`

**Response 201**
```json
{
  "task": {
    "projectId": "proj_1709123456789",
    "taskId": "task_1709123456789",
    "title": "Design homepage mockups",
    "status": "open",
    "createdAt": "2026-02-28T10:00:00.000Z"
  },
  "message": "Task created successfully"
}
```

---

### PATCH /tasks/{taskId}

Updates task fields. Used for moving tasks between Kanban columns.

**Request**
```http
PATCH /tasks/task_1709123456789
Authorization: <id_token>
Content-Type: application/json
```

```json
{
  "projectId": "proj_1709123456789",
  "status": "in_progress"
}
```

> ⚠️ `projectId` is **required** in the body because it is the DynamoDB partition key.

**Updatable fields:** `status`, `priority`, `title`, `description`, `dueDate`, `assigneeId`  
**Auto-set:** `updatedAt`

**Status values:** `open` | `in_progress` | `done`  
**Priority values:** `low` | `medium` | `high`

**Response 200**
```json
{
  "task": { ...updatedAttributes },
  "message": "Task updated successfully"
}
```

**Error responses**
- `400` — Missing `taskId` or `projectId`
- `404` — Task does not exist
- `401` — Invalid token

---

### GET /files/upload

Generates a pre-signed S3 URL for direct browser-to-S3 file upload.

**Request**
```http
GET /files/upload?fileName=document.pdf&fileType=application/pdf
Authorization: <id_token>
```

**Query Parameters**

| Parameter | Required | Description |
|---|---|---|
| `fileName` | ✅ Yes | Original file name |
| `fileType` | ✅ Yes | MIME type (e.g. `application/pdf`, `image/png`) |

**Response 200**
```json
{
  "uploadUrl": "https://YOUR_BUCKET.s3.amazonaws.com/uploads/org_yourcompany/1709123456_document.pdf?X-Amz-...",
  "key": "uploads/org_yourcompany/1709123456_document.pdf",
  "bucket": "your-uploads-bucket",
  "expiresIn": 300
}
```

**How to use the uploadUrl**
```javascript
// PUT the file directly to S3 — NO Authorization header needed here
await fetch(uploadUrl, {
  method: 'PUT',
  body: file,
  headers: { 'Content-Type': file.type }
});
```

> The pre-signed URL is self-authenticating. Do not add an Authorization header to the S3 PUT request.

---

## Error Response Format

All errors follow this structure:

```json
{
  "error": "Human-readable description",
  "message": "Detailed technical message"
}
```

| Status Code | Meaning |
|---|---|
| `400` | Bad request — missing required parameter |
| `401` | Unauthorized — missing, expired, or invalid JWT |
| `404` | Not found — resource does not exist |
| `500` | Internal error — check CloudWatch logs |

---

## CORS

All Lambda responses include:

```
Access-Control-Allow-Origin:  *
Access-Control-Allow-Headers: Content-Type, Authorization
Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS
```

---

## Rate Limits

Default API Gateway limits:

| Limit | Value |
|---|---|
| Steady-state requests | 10,000 req/sec |
| Burst | 5,000 req |

Adjust via **API Gateway → Usage Plans** if needed.
