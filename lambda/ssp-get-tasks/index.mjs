import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, QueryCommand } from "@aws-sdk/lib-dynamodb";

const client = new DynamoDBClient({ region: process.env.AWS_REGION });
const docClient = DynamoDBDocumentClient.from(client);

export const handler = async (event) => {
  console.log("Get tasks event:", JSON.stringify(event, null, 2));

  try {
    const claims = event.requestContext?.authorizer?.claims;
    const orgId = claims?.["custom:orgId"] || "org_test001";

    // projectId is required
    const projectId = event.queryStringParameters?.projectId;

    if (!projectId) {
      return {
        statusCode: 400,
        headers: corsHeaders(),
        body: JSON.stringify({ error: "projectId query parameter is required" })
      };
    }

    const status = event.queryStringParameters?.status;
    const assigneeId = event.queryStringParameters?.assigneeId;

    console.log(`Fetching tasks for projectId: ${projectId}, orgId: ${orgId}`);

    let filterExpression = undefined;
    let expressionValues = { ":projectId": projectId };
    let expressionNames = {};

    if (status) {
      filterExpression = "#status = :status";
      expressionValues[":status"] = status;
      expressionNames["#status"] = "status";
    }

    if (assigneeId) {
      filterExpression = filterExpression
        ? `${filterExpression} AND assigneeId = :assigneeId`
        : "assigneeId = :assigneeId";
      expressionValues[":assigneeId"] = assigneeId;
    }

    const command = new QueryCommand({
      TableName: process.env.TASKS_TABLE || "ssp-tasks",
      KeyConditionExpression: "projectId = :projectId",
      FilterExpression: filterExpression,
      ExpressionAttributeValues: expressionValues,
      ...(Object.keys(expressionNames).length > 0 && {
        ExpressionAttributeNames: expressionNames
      })
    });

    const response = await docClient.send(command);

    const sorted = (response.Items || []).sort((a, b) => {
      if (a.status === "open" && b.status !== "open") return -1;
      if (a.status !== "open" && b.status === "open") return 1;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });

    return {
      statusCode: 200,
      headers: corsHeaders(),
      body: JSON.stringify({
        tasks: sorted,
        count: response.Count,
        projectId
      })
    };

  } catch (error) {
    console.error("Error fetching tasks:", error);
    return {
      statusCode: 500,
      headers: corsHeaders(),
      body: JSON.stringify({
        error: "Failed to fetch tasks",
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
