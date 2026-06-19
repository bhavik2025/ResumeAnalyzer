import { DynamoDBClient, GetItemCommand } from '@aws-sdk/client-dynamodb';

const dynamo = new DynamoDBClient({ region: process.env.AWS_REGION ?? 'us-east-1' });
const TABLE_NAME = process.env.TABLE_NAME;

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  'Content-Type': 'application/json',
};

export const handler = async (event) => {
  try {
    const userId = event.requestContext?.authorizer?.claims?.sub;
    if (!userId) {
      return { statusCode: 401, headers, body: JSON.stringify({ error: 'Unauthorized' }) };
    }

    const analysisId = event.pathParameters?.analysisId;
    if (!analysisId) {
      return { statusCode: 400, headers, body: JSON.stringify({ error: 'analysisId is required' }) };
    }

    const result = await dynamo.send(new GetItemCommand({
      TableName: TABLE_NAME,
      Key: {
        userId: { S: userId },
        analysisId: { S: analysisId },
      },
    }));

    if (!result.Item) {
      return { statusCode: 404, headers, body: JSON.stringify({ error: 'Analysis not found' }) };
    }

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify(unmarshall(result.Item)),
    };
  } catch (err) {
    console.error('getAnalysis error:', err);
    return { statusCode: 500, headers, body: JSON.stringify({ error: 'Internal server error' }) };
  }
};

// Minimal unmarshaller (avoids pulling in @aws-sdk/util-dynamodb for bundle size)
function unmarshall(item) {
  const result = {};
  for (const [key, value] of Object.entries(item)) {
    if (value.S !== undefined) result[key] = value.S;
    else if (value.N !== undefined) result[key] = Number(value.N);
    else if (value.BOOL !== undefined) result[key] = value.BOOL;
    else if (value.L !== undefined) result[key] = value.L.map(v => v.S ?? v.N ?? v.BOOL ?? null);
    else if (value.M !== undefined) result[key] = unmarshall(value.M);
    else if (value.NULL) result[key] = null;
  }
  return result;
}
