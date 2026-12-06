const OWNER = "jaydebbarua05-ship-it";
const REPO = "-LT-APK-Builder";
const BRANCH = "main";
const WORKFLOW = "build-apk.yml";

const headers = {
Authorization: "Bearer ${process.env.GH_TOKEN}",
Accept: "application/vnd.github+json",
"X-GitHub-Api-Version": "2022-11-28"
};

async function githubRequest(url, options = {}) {
const response = await fetch(url, {
...options,
headers: { ...headers, ...options.headers }
});

const text = await response.text();

if (!response.ok) {
throw new Error("GitHub API ${response.status}: ${text}");
}

return text ? JSON.parse(text) : null;
}

exports.handler = async (event) => {
const cors = {
"Access-Control-Allow-Origin": "*",
"Access-Control-Allow-Headers": "Content-Type",
"Access-Control-Allow-Methods": "POST, OPTIONS",
"Content-Type": "application/json"
};

if (event.httpMethod === "OPTIONS") {
return { statusCode: 200, headers: cors, body: "" };
}

if (event.httpMethod !== "POST") {
return {
statusCode: 405,
headers: cors,
body: JSON.stringify({ error: "Method not allowed" })
};
}

try {
if (!process.env.GH_TOKEN) {
throw new Error("GH_TOKEN is missing in Netlify.");
}

const data = JSON.parse(event.body || "{}");

if (!["html", "zip"].includes(data.type)) {
  throw new Error("Invalid website type.");
}

if (!data.content || typeof data.content !== "string") {
  throw new Error("Website file is missing.");
}

if (data.content.length > 10000000) {
  throw new Error("File is too large.");
}

if (!data.appName || !data.packageName || !data.versionName) {
  throw new Error("App settings are missing.");
}

const filePath = data.type === "html"
  ? "app/src/main/assets/index.html"
  : "app/src/main/assets/site.zip";

const apiUrl =
  `https://api.github.com/repos/${OWNER}/${REPO}/contents/${filePath}`;

let sha = null;

try {
  const existing = await githubRequest(
    `${apiUrl}?ref=${BRANCH}`
  );
  sha = existing.sha;
} catch (error) {
  if (!String(error.message).includes("404")) {
    throw error;
  }
}

const fileBody = {
  message: `Upload website: ${data.filename || data.type}`,
  content: data.content,
  branch: BRANCH
};

if (sha) fileBody.sha = sha;

await githubRequest(apiUrl, {
  method: "PUT",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(fileBody)
});

const dispatchUrl =
  `https://api.github.com/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/dispatches`;

await githubRequest(dispatchUrl, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    ref: BRANCH,
    inputs: {
      content_type: data.type
    }
  })
});

// Wait briefly, then identify the newly created workflow run.
await new Promise(resolve => setTimeout(resolve, 2000));

const runs = await githubRequest(
  `https://api.github.com/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/runs?branch=${BRANCH}&event=workflow_dispatch&per_page=10`
);

const run = runs.workflow_runs?.[0];

if (!run) {
  throw new Error("Workflow started but Run ID could not be found.");
}

return {
  statusCode: 200,
  headers: cors,
  body: JSON.stringify({
    success: true,
    message: "APK build started successfully.",
    run_id: run.id,
    run_url: run.html_url,
    status: run.status
  })
};

} catch (error) {
return {
statusCode: 500,
headers: cors,
body: JSON.stringify({
success: false,
error: error.message
})
};
}
};
