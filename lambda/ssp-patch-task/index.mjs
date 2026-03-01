import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, UpdateCommand, GetCommand } from "@aws-sdk/lib-dynamodb";

const client = new DynamoDBClient({ region: process.env.AWS_REGION });
const docClient = DynamoDBDocumentClient.from(client);

/**
 * PATCH /tasks/{taskId}
 * Updates task fields — used for moving tasks between Kanban columns.
 *
 * Body: { projectId, status, priority, assigneeId, title, description, dueDate }
 * projectId is REQUIRED because it is the DynamoDB partition key.
 */
export const handler = async (event) => {
  console.log("Patch task event:", JSON.stringify(event, null, 2));

  try {
    const claims = event.requestContext?.authorizer?.claims;
    const orgId   = claims?.["custom:orgId"] || "org_test001";
    const taskId  = event.pathParameters?.taskId;

    if (!taskId) {
      return respond(400, { error: "taskId path parameter is required" });
    }

    const body = JSON.parse(event.body || "{}");
    const { projectId, status, priority, title, description, dueDate, assigneeId } = body;

    if (!projectId) {
      return respond(400, { error: "projectId is required in request body" });
    }

    // Build a dynamic UpdateExpression from whichever fields were provided
    const updates   = {};
    const allowed   = { status, priority, title, description, dueDate, assigneeId };
    for (const [key, val] of Object.entries(allowed)) {
      if (val !== undefined) updates[key] = val;
    }
    updates.updatedAt = new Date().toISOString();

    const setExpressions = Object.keys(updates).map(k => `#${k} = :${k}`);
    const expressionNames  = Object.fromEntries(Object.keys(updates).map(k => [`#${k}`, k]));
    const expressionValues = Object.fromEntries(Object.entries(updates).map(([k, v]) => [`:${k}`, v]));

    const command = new UpdateCommand({
      TableName: process.env.TASKS_TABLE || "ssp-tasks",
      Key:       { projectId, taskId },
      UpdateExpression: `SET ${setExpressions.join(", ")}`,
      ExpressionAttributeNames:  expressionNames,
      ExpressionAttributeValues: expressionValues,
      ConditionExpression: "attribute_exists(taskId)", // fail if task not found
      ReturnValues: "ALL_NEW"
    });

    const result = await docClient.send(command);

    return respond(200, {
      task:    result.Attributes,
      message: "Task updated successfully"
    });

  } catch (error) {
    if (error.name === "ConditionalCheckFailedException") {
      return respond(404, { error: "Task not found" });
    }
    console.error("Error updating task:", error);
    return respond(500, { error: "Failed to update task", message: error.message });
  }
};

function respond(statusCode, body) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin":  "*",
      "Access-Control-Allow-Headers": "Content-Type,Authorization",
      "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS"
    },
    body: JSON.stringify(body)
  };
}
