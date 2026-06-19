import * as cdk from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as s3n from 'aws-cdk-lib/aws-s3-notifications';
import { Construct } from 'constructs';
import * as path from 'path';

export class ResumeAnalyzerStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // ─── S3 Bucket ───────────────────────────────────────────────────────────
    const uploadsBucket = new s3.Bucket(this, 'UploadsBucket', {
      bucketName: `resume-analyzer-uploads-${this.account}`,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      versioned: false,
      lifecycleRules: [
        {
          id: 'DeleteAfter30Days',
          expiration: cdk.Duration.days(30),
        },
      ],
      cors: [
        {
          allowedHeaders: ['*'],
          allowedMethods: [s3.HttpMethods.PUT],
          allowedOrigins: ['*'], // Tighten to your frontend domain in production
          maxAge: 3000,
        },
      ],
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // ─── DynamoDB Table ───────────────────────────────────────────────────────
    const analysesTable = new dynamodb.Table(this, 'AnalysesTable', {
      tableName: 'resume-analyses',
      partitionKey: { name: 'userId', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'analysisId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // ─── Cognito User Pool ────────────────────────────────────────────────────
    const userPool = new cognito.UserPool(this, 'UserPool', {
      userPoolName: 'resume-analyzer-users',
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true },
      passwordPolicy: {
        minLength: 8,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: false,
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const userPoolClient = new cognito.UserPoolClient(this, 'UserPoolClient', {
      userPool,
      userPoolClientName: 'resume-analyzer-client',
      generateSecret: false,
      authFlows: {
        userSrp: true,
        userPassword: false,
      },
      supportedIdentityProviders: [cognito.UserPoolClientIdentityProvider.COGNITO],
    });

    // ─── Shared Lambda Role ───────────────────────────────────────────────────
    const lambdaRole = new iam.Role(this, 'LambdaRole', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaBasicExecutionRole'),
      ],
      inlinePolicies: {
        ResumeAnalyzerPolicy: new iam.PolicyDocument({
          statements: [
            new iam.PolicyStatement({
              actions: ['s3:PutObject', 's3:GetObject', 's3:DeleteObject'],
              resources: [`${uploadsBucket.bucketArn}/*`],
            }),
            new iam.PolicyStatement({
              actions: ['dynamodb:PutItem', 'dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:UpdateItem'],
              resources: [analysesTable.tableArn],
            }),
            new iam.PolicyStatement({
              actions: ['bedrock:InvokeModel'],
              resources: ['*'],
            }),
            new iam.PolicyStatement({
              actions: ['ses:SendEmail', 'ses:SendRawEmail'],
              resources: ['*'],
            }),
            new iam.PolicyStatement({
              actions: ['cognito-idp:GetUser', 'cognito-idp:AdminGetUser'],
              resources: [userPool.userPoolArn],
            }),
          ],
        }),
      },
    });

    // ─── Lambda: generateUploadUrl ────────────────────────────────────────────
    const generateUploadUrlFn = new lambda.Function(this, 'GenerateUploadUrl', {
      functionName: 'resume-analyzer-generate-upload-url',
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'index.handler',
      code: lambda.Code.fromAsset(path.join(__dirname, '../../lambdas/generate-upload-url')),
      role: lambdaRole,
      timeout: cdk.Duration.seconds(10),
      environment: {
        BUCKET_NAME: uploadsBucket.bucketName,
        TABLE_NAME: analysesTable.tableName,
      },
    });

    // ─── Lambda: analyzeResume (S3 triggered) ─────────────────────────────────
    const analyzeResumeFn = new lambda.Function(this, 'AnalyzeResume', {
      functionName: 'resume-analyzer-analyze-resume',
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'index.handler',
      code: lambda.Code.fromAsset(path.join(__dirname, '../../lambdas/analyze-resume')),
      role: lambdaRole,
      timeout: cdk.Duration.seconds(120), // Textract + Bedrock can be slow
      memorySize: 512,
      environment: {
        BUCKET_NAME: uploadsBucket.bucketName,
        TABLE_NAME: analysesTable.tableName,
        USER_POOL_ID: userPool.userPoolId,
        SES_FROM_EMAIL: process.env.SES_FROM_EMAIL ?? 'noreply@example.com',
        APP_URL: process.env.APP_URL ?? 'http://localhost:3000',
      },
    });

    // S3 trigger: fires analyzeResume when a PDF is uploaded
    uploadsBucket.addEventNotification(
      s3.EventType.OBJECT_CREATED,
      new s3n.LambdaDestination(analyzeResumeFn),
      { prefix: 'uploads/', suffix: '.pdf' }
    );

    // ─── Lambda: getAnalysis ──────────────────────────────────────────────────
    const getAnalysisFn = new lambda.Function(this, 'GetAnalysis', {
      functionName: 'resume-analyzer-get-analysis',
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'index.handler',
      code: lambda.Code.fromAsset(path.join(__dirname, '../../lambdas/get-analysis')),
      role: lambdaRole,
      timeout: cdk.Duration.seconds(10),
      environment: {
        TABLE_NAME: analysesTable.tableName,
      },
    });

    // ─── Lambda: listAnalyses ─────────────────────────────────────────────────
    const listAnalysesFn = new lambda.Function(this, 'ListAnalyses', {
      functionName: 'resume-analyzer-list-analyses',
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'index.handler',
      code: lambda.Code.fromAsset(path.join(__dirname, '../../lambdas/list-analyses')),
      role: lambdaRole,
      timeout: cdk.Duration.seconds(10),
      environment: {
        TABLE_NAME: analysesTable.tableName,
      },
    });

    // ─── API Gateway ──────────────────────────────────────────────────────────
    const api = new apigateway.RestApi(this, 'ResumeAnalyzerApi', {
      restApiName: 'resume-analyzer-api',
      description: 'Resume Analyzer REST API',
      defaultCorsPreflightOptions: {
        allowOrigins: apigateway.Cors.ALL_ORIGINS,
        allowMethods: apigateway.Cors.ALL_METHODS,
        allowHeaders: ['Content-Type', 'Authorization'],
      },
      deployOptions: {
        stageName: 'prod',
      },
    });

    // Cognito authorizer
    const authorizer = new apigateway.CognitoUserPoolsAuthorizer(this, 'CognitoAuthorizer', {
      cognitoUserPools: [userPool],
      authorizerName: 'CognitoAuthorizer',
    });

    const authOptions: apigateway.MethodOptions = {
      authorizer,
      authorizationType: apigateway.AuthorizationType.COGNITO,
    };

    // POST /upload-url  (auth required)
    const uploadUrlResource = api.root.addResource('upload-url');
    uploadUrlResource.addMethod(
      'POST',
      new apigateway.LambdaIntegration(generateUploadUrlFn),
      authOptions
    );

    // GET /analyses  (auth required)
    const analysesResource = api.root.addResource('analyses');
    analysesResource.addMethod(
      'GET',
      new apigateway.LambdaIntegration(listAnalysesFn),
      authOptions
    );

    // GET /analyses/{analysisId}  (auth required)
    const analysisResource = analysesResource.addResource('{analysisId}');
    analysisResource.addMethod(
      'GET',
      new apigateway.LambdaIntegration(getAnalysisFn),
      authOptions
    );

    // ─── Outputs ──────────────────────────────────────────────────────────────
    new cdk.CfnOutput(this, 'UserPoolId', {
      value: userPool.userPoolId,
      description: 'Cognito User Pool ID → NEXT_PUBLIC_USER_POOL_ID',
      exportName: 'ResumeAnalyzerUserPoolId',
    });

    new cdk.CfnOutput(this, 'UserPoolClientId', {
      value: userPoolClient.userPoolClientId,
      description: 'Cognito App Client ID → NEXT_PUBLIC_USER_POOL_CLIENT_ID',
      exportName: 'ResumeAnalyzerUserPoolClientId',
    });

    new cdk.CfnOutput(this, 'ApiUrl', {
      value: api.url,
      description: 'API Gateway URL → NEXT_PUBLIC_API_URL',
      exportName: 'ResumeAnalyzerApiUrl',
    });

    new cdk.CfnOutput(this, 'BucketName', {
      value: uploadsBucket.bucketName,
      description: 'S3 uploads bucket name',
      exportName: 'ResumeAnalyzerBucketName',
    });
  }
}
