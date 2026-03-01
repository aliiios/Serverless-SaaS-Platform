import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";

const client = new DynamoDBClient({ region: process.env.AWS_REGION });
const docClient = DynamoDBDocumentClient.from(client);

export const handler = async (event) => {
  console.log("Create project event:", JSON.stringify(event, null, 2));

  try {
    const claims = event.requestContext?.authorizer?.claims;
    const orgId = claims?.["custom:orgId"] || "org_test001";
    const creatorEmail = claims?.email || "unknown";

    const body = JSON.parse(event.body || "{}");
    const { name, description, color, dueDate, status } = body;

    if (!name) {
      return {
        statusCode: 400,
        headers: corsHeaders(),
        body: JSON.stringify({ error: "name is required" })
      };
    }

    const projectId = `proj_${Date.now()}`;
    const createdAt = new Date().toISOString();

    const project = {
      orgId,
      projectId,
      name,
      description: description || "",
      color: color || "#4f6ef7",
      status: status || "active",
      progress: 0,
      dueDate: dueDate || null,
      createdBy: creatorEmail,
      createdAt
    };

    await docClient.send(new PutCommand({
      TableName: process.env.PROJECTS_TABLE || "ssp-projects",
      Item: project
    }));

    console.log(`Project created: ${projectId} for org: ${orgId}`);

    return {
      statusCode: 201,
      headers: corsHeaders(),
      body: JSON.stringify({
        project,
        message: "Project created successfully"
      })
    };

  } catch (error) {
    console.error("Error creating project:", error);
    return {
      statusCode: 500,
      headers: corsHeaders(),
      body: JSON.stringify({
        error: "Failed to create project",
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
