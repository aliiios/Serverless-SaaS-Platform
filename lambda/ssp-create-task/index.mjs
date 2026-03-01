import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";

const client = new DynamoDBClient({ region: process.env.AWS_REGION });
const docClient = DynamoDBDocumentClient.from(client);

export const handler = async (event) => {
  console.log("Create task event:", JSON.stringify(event, null, 2));

  try {
    const claims = event.requestContext?.authorizer?.claims;
    const orgId = claims?.["custom:orgId"] || "org_test001";
    const creatorEmail = claims?.email || "unknown";

    const body = JSON.parse(event.body || "{}");
    const { title, description, projectId, priority, dueDate, assigneeId } = body;

    if (!title) {
      return {
        statusCode: 400,
        headers: corsHeaders(),
        body: JSON.stringify({ error: "title is required" })
      };
    }

    if (!projectId) {
      return {
        statusCode: 400,
        headers: corsHeaders(),
        body: JSON.stringify({ error: "projectId is required" })
      };
    }

    const taskId = `task_${Date.now()}`;
    const createdAt = new Date().toISOString();

    const task = {
      projectId,
      taskId,
      orgId,
      title,
      description: description || "",
      status: "open",
      priority: priority || "medium",
      dueDate: dueDate || null,
      assigneeId: assigneeId || null,
      createdBy: creatorEmail,
      createdAt
    };

    await docClient.send(new PutCommand({
      TableName: process.env.TASKS_TABLE || "ssp-tasks",
      Item: task
    }));

    console.log(`Task created: ${taskId} for project: ${projectId}`);

    return {
      statusCode: 201,
      headers: corsHeaders(),
      body: JSON.stringify({
        task,
        message: "Task created successfully"
      })
    };

  } catch (error) {
    console.error("Error creating task:", error);
    return {
      statusCode: 500,
      headers: corsHeaders(),
      body: JSON.stringify({
        error: "Failed to create task",
        message: error.message
      })
    };
  }
};

function corsHeaders() {
  return {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS"
  };
}
