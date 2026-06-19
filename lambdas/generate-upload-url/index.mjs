import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { DynamoDBClient, PutItemCommand } from '@aws-sdk/client-dynamodb';
import { randomUUID } from 'crypto';

const s3 = new S3Client({ region: process.env.AWS_REGION ?? 'us-east-1' });
const dynamo = new DynamoDBClient({ region: process.env.AWS_REGION ?? 'us-east-1' });

const BUCKET_NAME = process.env.BUCKET_NAME;
const TABLE_NAME = process.env.TABLE_NAME;

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  'Content-Type': 'application/json',
};

export const handler = async (event) => {
  try {
    // userId comes from Cognito JWT claims injected by API Gateway authorizer
    const userId = event.requestContext?.authorizer?.claims?.sub;
    if (!userId) {
      return { statusCode: 401, headers, body: JSON.stringify({ error: 'Unauthorized' }) };
    }

    const { fileName } = JSON.parse(event.body ?? '{}');
    if (!fileName) {
      return { statusCode: 400, headers, body: JSON.stringify({ error: 'fileName is required' }) };
    }

    // Sanitize filename
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const analysisId = randomUUID();
    const s3Key = `uploads/${userId}/${analysisId}/${safeName}`;

    // Generate a pre-signed PUT URL valid for 5 minutes
    const command = new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: s3Key,
      ContentType: 'application/pdf',
    });
    const uploadUrl = await getSignedUrl(s3, command, { expiresIn: 300 });

    // Create a "pending" analysis record so the frontend can poll immediately
    await dynamo.send(new PutItemCommand({
      TableName: TABLE_NAME,
      Item: {
        userId: { S: userId },
        analysisId: { S: analysisId },
        fileName: { S: safeName },
        s3Key: { S: s3Key },
        status: { S: 'pending' },
        createdAt: { S: new Date().toISOString() },
      },
    }));

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ uploadUrl, s3Key, analysisId }),
    };
  } catch (err) {
    console.error('generateUploadUrl error:', err);
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: 'Internal server error' }),
    };
  }
};
