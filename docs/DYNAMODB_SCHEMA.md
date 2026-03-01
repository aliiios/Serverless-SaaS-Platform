# DynamoDB Schema

SSP uses 4 DynamoDB tables with **on-demand (pay-per-request)** capacity.  
All tables have **encryption at rest** enabled and **Point-in-Time Recovery (PITR)** recommended for production.

---

## Table: ssp-projects

**Purpose:** Stores all projects, partitioned by organization.

| Attribute | Type | Key | Description |
|---|---|---|---|
| `orgId` | String | **Partition Key** | Organization identifier from JWT `custom:orgId` |
| `projectId` | String | **Sort Key** | Unique project ID — format: `proj_{timestamp}` |
| `name` | String | | Project display name |
| `description` | String | | Project description |
| `color` | String | | Hex color code (e.g. `#4f6ef7`) |
| `status` | String | | `active` / `review` / `planning` / `done` |
| `progress` | Number | | 0–100 completion percentage |
| `dueDate` | String | | ISO date string (e.g. `2026-04-15`) |
| `createdBy` | String | | Creator's email address |
| `createdAt` | String | | ISO timestamp |

**Access patterns:**
- Get all projects for org: `orgId = :orgId` → returns all projects sorted by `projectId`
- Get single project: `orgId = :orgId AND projectId = :projectId`

---

## Table: ssp-tasks

**Purpose:** Stores tasks, partitioned by project. Includes a GSI for org-wide queries.

| Attribute | Type | Key | Description |
|---|---|---|---|
| `projectId` | String | **Partition Key** | Parent project ID |
| `taskId` | String | **Sort Key** | Unique task ID — format: `task_{timestamp}` |
| `title` | String | | Task title |
| `description` | String | | Task description |
| `status` | String | | `open` / `in_progress` / `done` |
| `priority` | String | | `high` / `medium` / `low` |
| `dueDate` | String | | ISO date string |
| `assigneeId` | String | | Cognito `sub` UUID of the assigned user |
| `orgId` | String | (GSI key) | Organization ID — used for cross-project queries |
| `createdBy` | String | | Creator's email address |
| `createdAt` | String | | ISO timestamp (also GSI sort key) |
| `updatedAt` | String | | ISO timestamp of last update |

**Primary access patterns:**
- Get tasks for a project: `projectId = :projectId`
- Filter by status: add `FilterExpression: #status = :status`
- Filter by assignee: add `FilterExpression: assigneeId = :assigneeId`

**GSI: orgId-createdAt-index**

| Key | Attribute |
|---|---|
| Partition key | `orgId` |
| Sort key | `createdAt` |
| Projection | ALL |

Used for: get all tasks across all projects for an organization, sorted by creation time.

---

## Table: ssp-organizations

**Purpose:** Stores organization metadata.

| Attribute | Type | Key | Description |
|---|---|---|---|
| `orgId` | String | **Partition Key** | Unique organization identifier |
| `name` | String | | Display name |
| `plan` | String | | `starter` / `pro` / `enterprise` |
| `ownerId` | String | | Cognito `sub` of the account owner |
| `createdAt` | String | | ISO timestamp |
| `memberCount` | Number | | Total number of members |
| `storageUsed` | Number | | Bytes used in S3 |

---

## Table: ssp-users

**Purpose:** Stores user profiles within organizations.

| Attribute | Type | Key | Description |
|---|---|---|---|
| `orgId` | String | **Partition Key** | Organization identifier |
| `userId` | String | **Sort Key** | Cognito `sub` UUID |
| `email` | String | | User email address |
| `name` | String | | Display name |
| `role` | String | | `admin` / `manager` / `member` |
| `joinedAt` | String | | ISO timestamp |
| `lastActive` | String | | ISO timestamp of last activity |

**Access patterns:**
- Get all users in org: `orgId = :orgId`
- Get specific user: `orgId = :orgId AND userId = :userId`

---

## Multi-Tenant Isolation

Every query is scoped to `orgId` extracted from the **verified JWT token** — not from the request body.

```javascript
// ✅ Correct — orgId from verified JWT claims
const orgId = event.requestContext?.authorizer?.claims?.['custom:orgId'];

// Query always scoped to caller's org
const result = await docClient.send(new QueryCommand({
  TableName: 'ssp-projects',
  KeyConditionExpression: 'orgId = :orgId',
  ExpressionAttributeValues: { ':orgId': orgId }
}));
```

Even if a malicious user sends `orgId: "some_other_org"` in the request body, the Lambda ignores it and uses the verified claim from the JWT — ensuring complete tenant isolation.

---

## ID Naming Convention

| ID Type | Format | Example |
|---|---|---|
| `projectId` | `proj_` + `Date.now()` | `proj_1709123456789` |
| `taskId` | `task_` + `Date.now()` | `task_1709123456789` |
| `orgId` | `org_` + identifier | `org_yourcompany` |
| `userId` | Cognito `sub` UUID | `242864e8-f0e1-...` |

---

## DynamoDB Reserved Words

`status` is a DynamoDB reserved word. Always alias it in queries:

```javascript
ExpressionAttributeNames: { '#status': 'status' },
FilterExpression: '#status = :status'
```
