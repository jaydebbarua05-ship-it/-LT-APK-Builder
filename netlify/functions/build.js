const OWNER = "jaydebbarua05-ship-it";
const REPO = "-LT-APK-Builder";
const BRANCH = "main";
const WORKFLOW = "build-apk.yml";

const headers = {
  Authorization: `Bearer ${process.env.GH_TOKEN}`,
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
    throw new Error(`GitHub API error ${response.status}: ${text}`);
  }

  return text ? JSON.parse(text) : null;
}

exports.handler = async (event) => {
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS"
  };

  if (event.httpMethod === "OPTIONS") {
    return {
      statusCode: 200,
      headers: corsHeaders,
      body: ""
    };
  }

  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      headers: corsHeaders,
      body: JSON.stringify({ error: "Method not allowed" })
    };
  }

  try {
    if (!process.env.GH_TOKEN) {
      throw new Error("GH_TOKEN is not configured in Netlify.");
    }

    const data = JSON.parse(event.body || "{}");

    if (!["html", "zip"].includes(data.type)) {
      throw new Error("Invalid file type.");
    }

    if (!data.content || typeof data.content !== "string") {
      throw new Error("File content is missing.");
    }

    if (data.content.length > 11000000) {
      throw new Error("File is too large.");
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
      message: `Upload website source: ${data.filename || data.type}`,
      content: data.content,
      branch: BRANCH
    };

    if (sha) fileBody.sha = sha;

    await githubRequest(apiUrl, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fileBody)
    });

    await githubRequest(
      `https://api.github.com/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/dispatches`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ref: BRANCH,
          inputs: { content_type: data.type }
        })
      }
    );

    const runs = await githubRequest(
      `https://api.github.com/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/runs?branch=${BRANCH}&per_page=5`
    );

    const run = runs.workflow_runs?.find(
      item => item.event === "workflow_dispatch"
    );

    return {
      statusCode: 200,
      headers: corsHeaders,
      body: JSON.stringify({
        success: true,
        message: "GitHub APK build has been started.",
        run_id: run?.id || null,
        run_url: run?.html_url || null
      })
    };

  } catch (error) {
    return {
      statusCode: 500,
      headers: corsHeaders,
      body: JSON.stringify({
        error: error.message
      })
    };
  }
};