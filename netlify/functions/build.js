
const OWNER = "jaydebbarua05-ship-it";
const REPO = "-LT-APK-Builder";
const BRANCH = "main";
const WORKFLOW = "build-apk.yml";
const API = "https://api.github.com";

const apiHeaders = {
  Authorization: `Bearer ${process.env.GH_TOKEN}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28"
};

async function githubRequest(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { ...apiHeaders, ...options.headers }
  });

  const text = await response.text();
  let data = {};

  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { message: text };
  }

  if (!response.ok) {
    throw new Error(`GitHub API ${response.status}: ${data.message || text}`);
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
      throw new Error("GH_TOKEN is missing in Netlify.");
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

    if (!fileBuffer.length || fileBuffer.length > 4 * 1024 * 1024) {
      throw new Error("File must be between 1 byte and 4 MB.");
    }

    if (type === "html" && !/\.html?$/i.test(filename || "")) {
      throw new Error("Please select an HTML file.");
    }

    if (type === "zip" && !/\.zip$/i.test(filename || "")) {
      throw new Error("Please select a ZIP file.");
    }

    const name = String(appName || "LT APK App").trim();
    const pkg = String(packageName || "com.lt.apkbuilder.app").trim();
    const version = String(versionName || "1.0").trim();

    if (!name || name.length > 40) {
      throw new Error("App name must be 1 to 40 characters.");
    }

    if (!/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(pkg)) {
      throw new Error("Invalid package name.");
    }

    if (!/^[0-9A-Za-z][0-9A-Za-z._+-]{0,19}$/.test(version)) {
      throw new Error("Invalid version name.");
    }

    const filePath = type === "html"
      ? "app/src/main/assets/index.html"
      : "app/src/main/assets/site.zip";

    const contentsUrl = `${API}/repos/${OWNER}/${REPO}/contents/${filePath}`;

    let existingFile = null;

    try {
      existingFile = await githubRequest(`${contentsUrl}?ref=${BRANCH}`);
    } catch (error) {
      if (!String(error.message).includes("404")) {
        throw error;
      }
    }

    const uploadBody = {
      message: `Upload website file: ${filename}`,
      content: fileBuffer.toString("base64"),
      branch: BRANCH
    };

    if (existingFile?.sha) {
      uploadBody.sha = existingFile.sha;
    }

    await githubRequest(contentsUrl, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(uploadBody)
    });

    const before = await githubRequest(
      `${API}/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/runs?event=workflow_dispatch&branch=${BRANCH}&per_page=1`
    );

    const previousRunId = before.workflow_runs?.[0]?.id || 0;

    await githubRequest(
      `${API}/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/dispatches`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ref: BRANCH,
          inputs: {
            content_type: type,
            app_name: name,
            package_name: pkg,
            version_name: version
          }
        })
      }
    );

    let runId = null;

    for (let attempt = 0; attempt < 5; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 1500));

      const runs = await githubRequest(
        `${API}/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/runs?event=workflow_dispatch&branch=${BRANCH}&per_page=5`
      );

      const newRun = (runs.workflow_runs || []).find(
        run => run.id > previousRunId
      );

      if (newRun) {
        runId = newRun.id;
        break;
      }
    }

    return send(200, {
      success: true,
      message: "Build request sent successfully.",
      run_id: runId,
      appName: name,
      packageName: pkg,
      versionName: version
    });

  } catch (error) {
    return send(500, {
      success: false,
      message: error.message || "Build request failed."
    });
  }
};
