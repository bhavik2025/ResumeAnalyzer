# AI-Powered Resume Analyzer — Step-by-Step Build Plan

## Overview

A serverless AWS app where users upload a resume PDF → AWS extracts and analyzes it → they get a score, skill gaps, and job-fit suggestions.

**Stack:** Next.js frontend · AWS Lambda · S3 · Textract · DynamoDB · Cognito · API Gateway · SES · Bedrock (Claude Haiku)

**Estimated time:** 2–3 weekends  
**Estimated cost:** $0–2

---

## Phase 0 — AWS Account Setup (1–2 hours)

1. Create a free AWS account at [aws.amazon.com](https://aws.amazon.com) if you don't have one.
2. Enable MFA on your root account immediately (Security → IAM → Root user → MFA).
3. Create an **IAM user** for development (never use root for daily work):
   - IAM → Users → Create user → attach `AdministratorAccess` policy
   - Generate Access Keys → download the CSV
4. Install and configure the AWS CLI:
   ```bash
   npm install -g aws-cdk
   pip install awscli
   aws configure   # paste your Access Key ID + Secret
   ```
5. Set your default region (use `us-east-1` — most services have best free-tier support there).
6. Install the AWS CDK (optional but recommended for infrastructure-as-code):
   ```bash
   npm install -g aws-cdk
   cdk --version   # verify
   ```

---

## Phase 1 — Storage & Database (2–3 hours)

### S3 — Resume storage

1. Go to S3 → Create bucket → name it `resume-analyzer-uploads-[yourname]`
2. Settings:
   - Region: `us-east-1`
   - Block all public access: ✅ ON (resumes are private)
   - Versioning: OFF (saves space on free tier)
3. Add a lifecycle rule to auto-delete files after 30 days (keeps you in free tier):
   - Management → Lifecycle rules → Create rule → Expiration: 30 days
4. Note your bucket name — you'll reference it everywhere.

### DynamoDB — Analysis results

1. Go to DynamoDB → Create table
2. Settings:
   - Table name: `resume-analyses`
   - Partition key: `userId` (String)
   - Sort key: `analysisId` (String)
   - Capacity mode: **On-demand** (free tier, no provisioning needed)
3. The item schema you'll store per analysis:
   ```json
   {
     "userId": "cognito-user-sub",
     "analysisId": "uuid-v4",
     "fileName": "resume.pdf",
     "s3Key": "uploads/userId/resume.pdf",
     "score": 78,
     "skills": ["React", "Node.js", "TypeScript"],
     "gaps": ["AWS", "Docker"],
     "summary": "Strong frontend developer...",
     "createdAt": "2026-06-18T10:00:00Z",
     "status": "completed"
   }
   ```

---

## Phase 2 — Auth with Cognito (2–3 hours)

1. Go to Cognito → Create User Pool
2. Settings:
   - Sign-in: Email
   - Password policy: default (keep it simple for now)
   - MFA: OFF (optional for portfolio)
   - Email: Send via Cognito (free, no SES setup needed yet)
   - App client: Create one named `resume-analyzer-client`
     - Auth flow: `ALLOW_USER_SRP_AUTH`, `ALLOW_REFRESH_TOKEN_AUTH`
     - No client secret (needed for browser-based apps)
3. Note down:
   - User Pool ID: `us-east-1_XXXXXXXXX`
   - Client ID: (from the App client)
4. In your Next.js app, install Amplify for easy Cognito integration:
   ```bash
   npm install aws-amplify @aws-amplify/ui-react
   ```
5. Configure Amplify in `lib/amplify.ts`:
   ```ts
   import { Amplify } from 'aws-amplify';
   
   Amplify.configure({
     Auth: {
       Cognito: {
         userPoolId: process.env.NEXT_PUBLIC_USER_POOL_ID!,
         userPoolClientId: process.env.NEXT_PUBLIC_USER_POOL_CLIENT_ID!,
       }
     }
   });
   ```
6. Add signup/login UI using `@aws-amplify/ui-react` `<Authenticator>` component — it handles the full auth flow out of the box.

---

## Phase 3 — Lambda Functions (4–6 hours)

You'll build two Lambda functions. Use Node.js 20.x runtime.

### IAM Role for Lambda

Before creating functions, set up a role with the permissions they need:

1. IAM → Roles → Create role → AWS Service → Lambda
2. Attach these policies:
   - `AmazonS3FullAccess` (or a scoped policy for your bucket)
   - `AmazonTextractFullAccess`
   - `AmazonDynamoDBFullAccess`
   - `AmazonSESFullAccess`
   - `AmazonBedrockFullAccess`
   - `CloudWatchLogsFullAccess`
3. Name the role `resume-analyzer-lambda-role`

### Lambda 1 — `generateUploadUrl`

Returns a pre-signed S3 URL so the browser can upload directly to S3 (no file passes through your API).

```js
// handler.js
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { v4 as uuidv4 } from 'uuid';

const s3 = new S3Client({ region: 'us-east-1' });

export const handler = async (event) => {
  const { userId, fileName } = JSON.parse(event.body);
  const analysisId = uuidv4();
  const s3Key = `uploads/${userId}/${analysisId}/${fileName}`;

  const command = new PutObjectCommand({
    Bucket: process.env.BUCKET_NAME,
    Key: s3Key,
    ContentType: 'application/pdf',
  });

  const uploadUrl = await getSignedUrl(s3, command, { expiresIn: 300 });

  return {
    statusCode: 200,
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify({ uploadUrl, s3Key, analysisId }),
  };
};
```

Deploy:
- Lambda → Create function → Author from scratch
- Runtime: Node.js 20.x
- Role: `resume-analyzer-lambda-role`
- Paste code, add env var `BUCKET_NAME`

### Lambda 2 — `analyzeResume`

Triggered by S3 upload event. Extracts text with Textract, analyzes with Bedrock, saves to DynamoDB, sends email.

```js
import { TextractClient, DetectDocumentTextCommand } from '@aws-sdk/client-textract';
import { BedrockRuntimeClient, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime';
import { DynamoDBClient, PutItemCommand } from '@aws-sdk/client-dynamodb';
import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';

const textract = new TextractClient({ region: 'us-east-1' });
const bedrock = new BedrockRuntimeClient({ region: 'us-east-1' });
const dynamo = new DynamoDBClient({ region: 'us-east-1' });
const ses = new SESClient({ region: 'us-east-1' });

export const handler = async (event) => {
  const record = event.Records[0];
  const bucket = record.s3.bucket.name;
  const key = decodeURIComponent(record.s3.object.key);

  // 1. Extract text from PDF using Textract
  const textractResult = await textract.send(new DetectDocumentTextCommand({
    Document: { S3Object: { Bucket: bucket, Name: key } }
  }));
  
  const resumeText = textractResult.Blocks
    .filter(b => b.BlockType === 'LINE')
    .map(b => b.Text)
    .join('\n');

  // 2. Analyze with Claude Haiku via Bedrock
  const prompt = `Analyze this resume and return a JSON object with:
  - score (0-100)
  - skills (array of detected skills)
  - gaps (array of missing in-demand skills for a full-stack dev role)
  - summary (2-3 sentence assessment)
  
  Resume:
  ${resumeText.slice(0, 4000)}
  
  Return only valid JSON, no markdown.`;

  const bedrockResponse = await bedrock.send(new InvokeModelCommand({
    modelId: 'anthropic.claude-haiku-20240307-v1:0',
    contentType: 'application/json',
    body: JSON.stringify({
      anthropic_version: 'bedrock-2023-05-31',
      max_tokens: 1024,
      messages: [{ role: 'user', content: prompt }]
    })
  }));

  const analysis = JSON.parse(
    JSON.parse(new TextDecoder().decode(bedrockResponse.body)).content[0].text
  );

  // Parse userId and analysisId from s3Key: uploads/{userId}/{analysisId}/filename
  const [, userId, analysisId] = key.split('/');

  // 3. Save to DynamoDB
  await dynamo.send(new PutItemCommand({
    TableName: process.env.TABLE_NAME,
    Item: {
      userId: { S: userId },
      analysisId: { S: analysisId },
      s3Key: { S: key },
      score: { N: String(analysis.score) },
      skills: { SS: analysis.skills },
      gaps: { SS: analysis.gaps },
      summary: { S: analysis.summary },
      status: { S: 'completed' },
      createdAt: { S: new Date().toISOString() },
    }
  }));

  // 4. Send email via SES (see Phase 6)
};
```

**Add S3 trigger to this Lambda:**
- Lambda → Configuration → Triggers → Add trigger → S3
- Bucket: your bucket, Event type: `PUT`, Prefix: `uploads/`

---

## Phase 4 — API Gateway (1–2 hours)

1. API Gateway → Create API → REST API
2. Create two resources:
   - `POST /upload-url` → integrate with `generateUploadUrl` Lambda
   - `GET /analysis/{analysisId}` → new Lambda that reads from DynamoDB
3. Enable CORS on each resource:
   - Actions → Enable CORS → Deploy
4. Deploy the API to a `prod` stage
5. Note the Invoke URL: `https://xxxxxxx.execute-api.us-east-1.amazonaws.com/prod`

### Lambda 3 — `getAnalysis` (quick one)

```js
import { DynamoDBClient, GetItemCommand } from '@aws-sdk/client-dynamodb';

const dynamo = new DynamoDBClient({ region: 'us-east-1' });

export const handler = async (event) => {
  const { analysisId } = event.pathParameters;
  const userId = event.requestContext.authorizer.claims.sub; // from Cognito JWT

  const result = await dynamo.send(new GetItemCommand({
    TableName: process.env.TABLE_NAME,
    Key: { userId: { S: userId }, analysisId: { S: analysisId } }
  }));

  return {
    statusCode: 200,
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify(result.Item),
  };
};
```

**Add Cognito Authorizer to API Gateway:**
- Authorizers → Create → Cognito → select your User Pool
- Attach to `GET /analysis/{analysisId}` method

---

## Phase 5 — Frontend in Next.js (4–6 hours)

### File structure additions

```
app/
  (auth)/
    login/page.tsx       ← Amplify Authenticator
  dashboard/
    page.tsx             ← list past analyses
    upload/page.tsx      ← resume upload form
    results/[id]/page.tsx ← display analysis results
lib/
  amplify.ts             ← Amplify config
  api.ts                 ← API Gateway helpers
```

### Upload flow (key logic)

```ts
// app/dashboard/upload/page.tsx
async function handleUpload(file: File) {
  // 1. Get pre-signed URL from your API
  const res = await fetch(`${API_URL}/upload-url`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await getToken()}` },
    body: JSON.stringify({ userId, fileName: file.name }),
  });
  const { uploadUrl, analysisId } = await res.json();

  // 2. Upload directly to S3 (no server in the middle)
  await fetch(uploadUrl, { method: 'PUT', body: file });

  // 3. Poll for results
  router.push(`/dashboard/results/${analysisId}`);
}
```

### Results page (key logic)

```ts
// app/dashboard/results/[id]/page.tsx
// Poll DynamoDB via API until status === 'completed'
useEffect(() => {
  const poll = setInterval(async () => {
    const data = await fetch(`${API_URL}/analysis/${id}`, {
      headers: { Authorization: `Bearer ${token}` }
    }).then(r => r.json());
    
    if (data.status?.S === 'completed') {
      setAnalysis(data);
      clearInterval(poll);
    }
  }, 2000);
  return () => clearInterval(poll);
}, []);
```

Display: score as a circular progress ring, skills as badges, gaps as highlighted pills with "learn this" links.

---

## Phase 6 — Email with SES (1 hour)

1. SES → Verified identities → Verify your email address
2. Add this to your `analyzeResume` Lambda after the DynamoDB save:

```js
await ses.send(new SendEmailCommand({
  Source: 'you@yourdomain.com',
  Destination: { ToAddresses: [userEmail] },
  Message: {
    Subject: { Data: `Your Resume Score: ${analysis.score}/100` },
    Body: {
      Html: {
        Data: `
          <h2>Resume Analysis Complete</h2>
          <p><strong>Score:</strong> ${analysis.score}/100</p>
          <p><strong>Skills detected:</strong> ${analysis.skills.join(', ')}</p>
          <p><strong>Skill gaps:</strong> ${analysis.gaps.join(', ')}</p>
          <p><strong>Summary:</strong> ${analysis.summary}</p>
          <p><a href="${APP_URL}/dashboard/results/${analysisId}">View full report →</a></p>
        `
      }
    }
  }
}));
```

3. To get the user's email: fetch it from Cognito before saving to DynamoDB, or pass it in the s3 object metadata at upload time.

---

## Phase 7 — CloudFront + Deployment (2 hours)

### Deploy Next.js

Option A — **Vercel** (easiest, free, zero config):
```bash
npm install -g vercel
vercel --prod
```
Set env vars in Vercel dashboard: `NEXT_PUBLIC_USER_POOL_ID`, `NEXT_PUBLIC_USER_POOL_CLIENT_ID`, `NEXT_PUBLIC_API_URL`.

Option B — **CloudFront + S3** (more AWS-native, shows more AWS knowledge):
- Build Next.js as static export (`output: 'export'` in `next.config.js`)
- Upload `/out` to an S3 bucket configured for static website hosting
- Create a CloudFront distribution pointing to that S3 bucket
- Set default root object to `index.html`, add error page redirect for SPA routing

---

## Phase 8 — Polish & Portfolio Prep (2–3 hours)

1. **Add loading states** — show a spinner/progress bar while Textract + Bedrock run (~5–15 seconds)
2. **Error handling** — what if Textract can't read the PDF? Show a friendly message.
3. **History view** — query DynamoDB for all analyses by userId, show a list on the dashboard
4. **README** — document the architecture, services used, and how to run locally
5. **Architecture diagram** — draw.io or Excalidraw, export as PNG, add to README
6. **Demo video** — Loom recording of the full flow (upload → results → email)

---

## Environment Variables Checklist

```env
# .env.local
NEXT_PUBLIC_USER_POOL_ID=us-east-1_XXXXXXXXX
NEXT_PUBLIC_USER_POOL_CLIENT_ID=xxxxxxxxxxxxxxxxxxxxxxxx
NEXT_PUBLIC_API_URL=https://xxxxxxx.execute-api.us-east-1.amazonaws.com/prod

# Lambda env vars (set in Lambda console)
BUCKET_NAME=resume-analyzer-uploads-yourname
TABLE_NAME=resume-analyses
SES_FROM_EMAIL=you@youremail.com
APP_URL=https://your-vercel-url.vercel.app
```

---

## What to Say on Your Resume / In Interviews

> "Built a serverless resume analyzer on AWS using S3, Lambda, API Gateway, Textract, DynamoDB, Cognito, SES, and Bedrock. Implemented event-driven architecture where S3 object uploads trigger Lambda functions for OCR and AI analysis. Used pre-signed URLs to enable direct browser-to-S3 uploads, reducing API Gateway load."

Key talking points:
- **Event-driven design** — S3 PUT triggers Lambda automatically, no polling infrastructure needed
- **Pre-signed URLs** — you understood not to funnel large files through your API
- **IAM least-privilege** — you set up scoped roles, not root credentials in code
- **Serverless tradeoffs** — cold starts vs. cost, when you'd use ECS instead

---

## Quick Reference: Build Order

| # | Task | Time | Service |
|---|------|------|---------|
| 1 | AWS account + IAM user + CLI | 1h | IAM |
| 2 | Create S3 bucket | 30m | S3 |
| 3 | Create DynamoDB table | 30m | DynamoDB |
| 4 | Set up Cognito User Pool | 1h | Cognito |
| 5 | Build `generateUploadUrl` Lambda | 1h | Lambda |
| 6 | Build `analyzeResume` Lambda | 2h | Lambda, Textract, Bedrock |
| 7 | Build `getAnalysis` Lambda | 30m | Lambda, DynamoDB |
| 8 | Wire up API Gateway | 1h | API Gateway |
| 9 | Build Next.js frontend | 4h | Next.js |
| 10 | Add SES email | 30m | SES |
| 11 | Deploy (Vercel + CloudFront) | 1h | CloudFront |
| 12 | Polish + README + demo | 2h | — |

**Total: ~15 hours across 2–3 weekends**
