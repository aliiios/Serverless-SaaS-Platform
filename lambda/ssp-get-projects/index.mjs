import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, QueryCommand } from "@aws-sdk/lib-dynamodb";

const client = new DynamoDBClient({ region: process.env.AWS_REGION });
const docClient = DynamoDBDocumentClient.from(client);

export const handler = async (event) => {
  console.log("Get projects event:", JSON.stringify(event, null, 2));

  try {
    // Extract orgId from JWT claims (multi-tenant isolation)
    const claims = event.requestContext?.authorizer?.claims;
    const orgId = claims?.["custom:orgId"] || "org_test001";

    console.log(`Fetching projects for orgId: ${orgId}`);

    const command = new QueryCommand({
      TableName: process.env.PROJECTS_TABLE || "ssp-projects",
      KeyConditionExpression: "orgId = :orgId",
      ExpressionAttributeValues: {
        ":orgId": orgId
      }
    });

    const response = await docClient.send(command);

    const projects = (response.Items || []).sort(
      (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
    );

    return {
      statusCode: 200,
      headers: corsHeaders(),
      body: JSON.stringify({
        projects,
        count: response.Count,
        orgId
      })
    };

  } catch (error) {
    console.error("Error fetching projects:", error);
    return {
      statusCode: 500,
      headers: corsHeaders(),
      body: JSON.stringify({
        error: "Failed to fetch projects",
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
