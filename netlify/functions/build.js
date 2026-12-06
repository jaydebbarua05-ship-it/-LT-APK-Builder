const OWNER = "jaydebbarua05-ship-it";
const REPO = "-LT-APK-Builder";
const BRANCH = "main";
const WORKFLOW = "build-apk.yml";

const API = "https://api.github.com";

const headers = {
Authorization: `Bearer ${process.env.GH_TOKEN}`,
Accept: "application/vnd.github+json",
"X-GitHub-Api-Version": "2022-11-28"
};

async function githubRequest(url, options = {}) {
const response = await fetch(url, {
...options,
headers: {
...headers,
...options.headers
}
});

const text = await response.text();

let data = {};
try {
data = text ? JSON.parse(text) : {};
} catch {
data = { message: text };
}

if (!response.ok) {
throw new Error(
`GitHub API ${response.status}: ${data.message || text}`
);
}

return data;
}

function send(statusCode, body) {
return {
statusCode,
headers: {
"Content-Type": "application/json",
"Access-Control-Allow-Origin": "*",
"Access-Control-Allow-Headers": "Content-Type",
"Access-Control-Allow-Methods": "POST, OPTIONS"
},
body: JSON.stringify(body)
};
}

exports.handler = async function (event) {
if (event.httpMethod === "OPTIONS") {
return send(200, { success: true });
}

if (event.httpMethod !== "POST") {
return send(405, {
success: false,
message: "Only POST requests are allowed."
});
}

try {
if (!process.env.GH_TOKEN) {
throw new Error("GH_TOKEN is missing in Netlify environment variables.");
}

const input = JSON.parse(event.body || "{}");

const {
  type,
  filename,
  content,
  appName,
  packageName,
  versionName
} = input;

if (!["html", "zip"].includes(type)) {
  throw new Error("Please select HTML or ZIP.");
}

if (!content || typeof content !== "string") {
  throw new Error("Please upload a valid file.");
}

const fileBuffer = Buffer.from(content, "base64");

if (fileBuffer.length === 0) {
  throw new Error("Uploaded file is empty.");
}

if (fileBuffer.length > 7 * 1024 * 1024) {
  throw new Error("File size must be 7 MB or less.");
}

if (type === "html" && !/\.html?$/i.test(filename || "")) {
  throw new Error("Please upload an HTML file.");
}

if (type === "zip" && !/\.zip$/i.test(filename || "")) {
  throw new Error("Please upload a ZIP file.");
}

const filePath = type === "html"
  ? "app/src/main/assets/index.html"
  : "app/src/main/assets/site.zip";

const encodedContent = fileBuffer.toString("base64");

const contentsUrl =
  `${API}/repos/${OWNER}/${REPO}/contents/${filePath}`;

let existingFile = null;

try {
  existingFile = await githubRequest(
    `${contentsUrl}?ref=${BRANCH}`
  );
} catch (error) {
  if (!String(error.message).includes("404")) {
    throw error;
  }
}

const uploadBody = {
  message: `Upload website file: ${filename || filePath}`,
  content: encodedContent,
  branch: BRANCH
};

if (existingFile && existingFile.sha) {
  uploadBody.sha = existingFile.sha;
}

await githubRequest(contentsUrl, {
  method: "PUT",
  headers: {
    "Content-Type": "application/json"
  },
  body: JSON.stringify(uploadBody)
});

const startedAt = new Date(Date.now() - 5000).toISOString();

await githubRequest(
  `${API}/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/dispatches`,
  {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      ref: BRANCH,
      inputs: {
        content_type: type
      }
    })
  }
);

let run = null;

for (let attempt = 0; attempt < 6; attempt++) {
  await new Promise(resolve => setTimeout(resolve, 2000));

  const result = await githubRequest(
    `${API}/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/runs?event=workflow_dispatch&branch=${BRANCH}&per_page=10`
  );

  run = (result.workflow_runs || []).find(item =>
    item.created_at >= startedAt
  );

  if (run) break;
}

return send(200, {
  success: true,
  message: "Build request sent successfully.",
  runId: run ? run.id : null,
  runUrl: run ? run.html_url : null,
  run_id: run ? run.id : null,
  run_url: run ? run.html_url : null,
  appName: appName || "",
  packageName: packageName || "",
  versionName: versionName || ""
});

} catch (error) {
return send(500, {
success: false,
message: error.message || "Build request failed."
});
}
};