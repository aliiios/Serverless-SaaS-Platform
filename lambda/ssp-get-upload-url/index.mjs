import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const s3Client = new S3Client({ region: process.env.AWS_REGION || "us-east-1" });

export const handler = async (event) => {
  console.log("Get upload URL event:", JSON.stringify(event, null, 2));

  try {
    const claims = event.requestContext?.authorizer?.claims;
    const orgId = claims?.["custom:orgId"] || "org_test001";

    const fileName = event.queryStringParameters?.fileName;
    const fileType = event.queryStringParameters?.fileType || "application/octet-stream";

    if (!fileName) {
      return {
        statusCode: 400,
        headers: corsHeaders(),
        body: JSON.stringify({ error: "fileName query parameter is required" })
      };
    }

    // Scope the S3 key to the org for isolation
    const key = `uploads/${orgId}/${Date.now()}_${fileName}`;
    const bucket = process.env.UPLOADS_BUCKET || "your-uploads-bucket-name";

    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      ContentType: fileType
    });

    // Pre-signed URL valid for 5 minutes
    const uploadUrl = await getSignedUrl(s3Client, command, { expiresIn: 300 });

    console.log(`Generated upload URL for: ${key}`);

    return {
      statusCode: 200,
      headers: corsHeaders(),
      body: JSON.stringify({
        uploadUrl,
        key,
        bucket,
        expiresIn: 300
      })
    };

  } catch (error) {
    console.error("Error generating upload URL:", error);
    return {
      statusCode: 500,
      headers: corsHeaders(),
      body: JSON.stringify({
        error: "Failed to generate upload URL",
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
