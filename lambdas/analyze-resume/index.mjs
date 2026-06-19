import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { BedrockRuntimeClient, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime';
import { DynamoDBClient, UpdateItemCommand } from '@aws-sdk/client-dynamodb';
import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import { CognitoIdentityProviderClient, AdminGetUserCommand } from '@aws-sdk/client-cognito-identity-provider';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const pdfParse = require('pdf-parse');

const REGION = process.env.AWS_REGION ?? 'us-east-1';

const s3Client = new S3Client({ region: REGION });
const bedrock = new BedrockRuntimeClient({ region: REGION });
const dynamo = new DynamoDBClient({ region: REGION });
const ses = new SESClient({ region: REGION });
const cognito = new CognitoIdentityProviderClient({ region: REGION });

const TABLE_NAME = process.env.TABLE_NAME;
const USER_POOL_ID = process.env.USER_POOL_ID;
const SES_FROM_EMAIL = process.env.SES_FROM_EMAIL;
const APP_URL = process.env.APP_URL ?? 'http://localhost:3000';

// ─── Main handler ─────────────────────────────────────────────────────────────
export const handler = async (event) => {
  for (const record of event.Records) {
    let userId, analysisId;
    try {
      const key = decodeURIComponent(record.s3?.object?.key?.replace(/\+/g, ' ') ?? '');
      const parts = key.split('/');
      userId = parts[1];
      analysisId = parts[2];
      await processRecord(record);
    } catch (err) {
      console.error('FATAL ERROR processing record:', err.name, err.message);
      // Mark as failed so the frontend shows an error instead of timing out
      if (userId && analysisId) {
        try {
          await updateStatus(userId, analysisId, 'failed');
        } catch (dbErr) {
          console.error('Could not update status to failed:', dbErr.message);
        }
      }
    }
  }
};

async function processRecord(record) {
  const bucket = record.s3.bucket.name;
  const key = decodeURIComponent(record.s3.object.key.replace(/\+/g, ' '));

  console.log(`Processing: s3://${bucket}/${key}`);

  // Parse userId and analysisId from key: uploads/{userId}/{analysisId}/{filename}
  const parts = key.split('/');
  if (parts.length < 4 || parts[0] !== 'uploads') {
    console.warn('Unexpected key format, skipping:', key);
    return;
  }
  const userId = parts[1];
  const analysisId = parts[2];

  // Mark as processing
  await updateStatus(userId, analysisId, 'processing');

  // 1. Extract text with Textract
  const resumeText = await extractText(bucket, key);
  console.log(`Extracted ${resumeText.length} characters`);

  // 2. Analyze with Claude Haiku via Bedrock
  const analysis = await analyzeWithBedrock(resumeText);
  console.log('Analysis complete, score:', analysis.score);

  // 3. Save results to DynamoDB
  await saveAnalysis(userId, analysisId, analysis, key);

  // 4. Send email (best effort — don't fail the whole flow if email fails)
  try {
    const userEmail = await getUserEmail(userId);
    if (userEmail) {
      await sendEmail(userEmail, analysis, analysisId);
    }
  } catch (emailErr) {
    console.warn('Email send failed (non-fatal):', emailErr.message);
  }
}

// ─── PDF Text Extraction (no Textract needed) ────────────────────────────────
async function extractText(bucket, key) {
  // Download PDF from S3
  const response = await s3Client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  const buffer = await streamToBuffer(response.Body);

  // Parse PDF and extract text
  const data = await pdfParse(buffer);
  return data.text;
}

function streamToBuffer(stream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on('data', chunk => chunks.push(chunk));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
  });
}

// ─── Bedrock (Amazon Titan Text Express) ─────────────────────────────────────
async function analyzeWithBedrock(resumeText) {
  const truncated = resumeText.slice(0, 6000);

  const prompt = `You are an expert technical recruiter. Analyze the following resume and respond with a JSON object only (no markdown, no explanation, no extra text).

The JSON must have exactly these fields:
{
  "score": <integer 0-100 representing overall resume quality>,
  "level": <"junior" or "mid" or "senior">,
  "skills": <array of strings of technical skills detected>,
  "gaps": <array of strings of in-demand skills missing for a full-stack or backend role>,
  "strengths": <array of 3-5 strings describing specific strengths>,
  "improvements": <array of 3-5 strings with concrete improvement suggestions>,
  "summary": <string with 2-3 sentence assessment of this candidate>
}

Resume text:
${truncated}

Respond with only the JSON object, nothing else.`;

  const body = JSON.stringify({
    messages: [
      { role: 'user', content: [{ text: prompt }] }
    ],
    inferenceConfig: {
      maxTokens: 1024,
      temperature: 0.1,
      topP: 0.9,
    },
  });

  const response = await bedrock.send(new InvokeModelCommand({
    modelId: 'amazon.nova-micro-v1:0',
    contentType: 'application/json',
    accept: 'application/json',
    body,
  }));

  const responseBody = JSON.parse(new TextDecoder().decode(response.body));
  const text = responseBody.output?.message?.content?.[0]?.text ?? '{}';

  // Strip any accidental markdown code fences
  const cleaned = text.replace(/```json?\n?/g, '').replace(/```/g, '').trim();

  // Find the JSON object in the response
  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error('No JSON found in Titan response: ' + text.slice(0, 200));

  return JSON.parse(jsonMatch[0]);
}

// ─── DynamoDB ─────────────────────────────────────────────────────────────────
async function saveAnalysis(userId, analysisId, analysis, s3Key) {
  await dynamo.send(new UpdateItemCommand({
    TableName: TABLE_NAME,
    Key: {
      userId: { S: userId },
      analysisId: { S: analysisId },
    },
    UpdateExpression: `SET
      #st = :status,
      score = :score,
      #lv = :level,
      skills = :skills,
      gaps = :gaps,
      strengths = :strengths,
      improvements = :improvements,
      summary = :summary,
      completedAt = :completedAt`,
    ExpressionAttributeNames: {
      '#st': 'status',
      '#lv': 'level',
    },
    ExpressionAttributeValues: {
      ':status': { S: 'completed' },
      ':score': { N: String(analysis.score ?? 0) },
      ':level': { S: analysis.level ?? 'mid' },
      ':skills': { L: (analysis.skills ?? []).map(s => ({ S: s })) },
      ':gaps': { L: (analysis.gaps ?? []).map(s => ({ S: s })) },
      ':strengths': { L: (analysis.strengths ?? []).map(s => ({ S: s })) },
      ':improvements': { L: (analysis.improvements ?? []).map(s => ({ S: s })) },
      ':summary': { S: analysis.summary ?? '' },
      ':completedAt': { S: new Date().toISOString() },
    },
  }));
}

async function updateStatus(userId, analysisId, status) {
  await dynamo.send(new UpdateItemCommand({
    TableName: TABLE_NAME,
    Key: { userId: { S: userId }, analysisId: { S: analysisId } },
    UpdateExpression: 'SET #st = :status',
    ExpressionAttributeNames: { '#st': 'status' },
    ExpressionAttributeValues: { ':status': { S: status } },
  }));
}

// ─── Cognito ──────────────────────────────────────────────────────────────────
async function getUserEmail(userId) {
  const result = await cognito.send(new AdminGetUserCommand({
    UserPoolId: USER_POOL_ID,
    Username: userId,
  }));
  const emailAttr = result.UserAttributes?.find(a => a.Name === 'email');
  return emailAttr?.Value ?? null;
}

// ─── SES ──────────────────────────────────────────────────────────────────────
async function sendEmail(toEmail, analysis, analysisId) {
  const scoreColor = analysis.score >= 75 ? '#22c55e' : analysis.score >= 50 ? '#f59e0b' : '#ef4444';
  const skillsList = (analysis.skills ?? []).map(s => `<li>${s}</li>`).join('');
  const gapsList = (analysis.gaps ?? []).map(s => `<li>${s}</li>`).join('');
  const improvementsList = (analysis.improvements ?? []).map(s => `<li>${s}</li>`).join('');

  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; color: #1f2937;">
  <h1 style="color: #111827;">Your Resume Analysis</h1>

  <div style="background: #f9fafb; border-radius: 12px; padding: 24px; margin: 20px 0; text-align: center;">
    <div style="font-size: 64px; font-weight: bold; color: ${scoreColor};">${analysis.score}</div>
    <div style="color: #6b7280; font-size: 18px;">out of 100</div>
    <div style="margin-top: 8px; background: ${scoreColor}22; color: ${scoreColor}; display: inline-block; padding: 4px 12px; border-radius: 999px; font-weight: 600; text-transform: capitalize;">${analysis.level ?? 'mid'} level</div>
  </div>

  <p>${analysis.summary}</p>

  <h2 style="color: #111827; border-bottom: 1px solid #e5e7eb; padding-bottom: 8px;">Skills Detected</h2>
  <ul style="columns: 2;">${skillsList}</ul>

  <h2 style="color: #111827; border-bottom: 1px solid #e5e7eb; padding-bottom: 8px;">Skill Gaps</h2>
  <ul>${gapsList}</ul>

  <h2 style="color: #111827; border-bottom: 1px solid #e5e7eb; padding-bottom: 8px;">How to Improve</h2>
  <ul>${improvementsList}</ul>

  <div style="margin-top: 32px; text-align: center;">
    <a href="${APP_URL}/dashboard/results/${analysisId}"
       style="background: #4f46e5; color: white; padding: 12px 28px; border-radius: 8px; text-decoration: none; font-weight: 600;">
      View Full Report →
    </a>
  </div>

  <p style="color: #9ca3af; font-size: 12px; margin-top: 32px;">Resume Analyzer · Powered by AWS Textract &amp; Claude AI</p>
</body>
</html>`;

  await ses.send(new SendEmailCommand({
    Source: SES_FROM_EMAIL,
    Destination: { ToAddresses: [toEmail] },
    Message: {
      Subject: { Data: `Your Resume Score: ${analysis.score}/100 — Analysis Complete` },
      Body: { Html: { Data: html } },
    },
  }));

  console.log(`Email sent to ${toEmail}`);
}
