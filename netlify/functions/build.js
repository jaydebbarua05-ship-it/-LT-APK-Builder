
const OWNER = "jaydebbarua05-ship-it";
const REPO = "-LT-APK-Builder";
const BRANCH = "main";
const WORKFLOW = "build-apk.yml";
const API = "https://api.github.com";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS"
};

function jsonResponse(statusCode, data) {
  return {
    statusCode,
    headers: {
      ...cors,
      "Content-Type": "application/json",
      "Cache-Control": "no-store"
    },
    body: JSON.stringify(data)
  };
}

function githubHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28"
  };
}

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") {
    return {
      statusCode: 204,
      headers: cors,
      body: ""
    };
  }

  try {
    const token = process.env.GH_TOKEN;

    if (!token) {
      throw new Error("GH_TOKEN is missing in Netlify environment variables.");
    }

    const headers = githubHeaders(token);

    // GET: Check build status or get artifact download link
    if (event.httpMethod === "GET") {
      const params = event.queryStringParameters || {};
      const action = params.action;

      if (action === "status") {
        const since = params.since;
        const sinceTime = Date.parse(since || "");

        if (!Number.isFinite(sinceTime)) {
          return jsonResponse(400, {
            error: "A valid since timestamp is required."
          });
        }

        const runsResponse = await fetch(
          `${API}/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/runs?branch=${BRANCH}&event=workflow_dispatch&per_page=20`,
          { headers }
        );

        if (!runsResponse.ok) {
          throw new Error("Could not check GitHub Actions status.");
        }

        const runsData = await runsResponse.json();

        const run = (runsData.workflow_runs || [])
          .filter(item =>
            item.event === "workflow_dispatch" &&
            Date.parse(item.created_at) >= sinceTime - 30000
          )
          .sort((a, b) =>
            Date.parse(b.created_at) - Date.parse(a.created_at)
          )[0];

        if (!run) {
          return jsonResponse(200, {
            ok: true,
            state: "waiting",
            message: "Waiting for GitHub Actions to start..."
          });
        }

        if (run.status !== "completed") {
          return jsonResponse(200, {
            ok: true,
            state: run.status || "queued",
            message: "APK is being built...",
            run_url: run.html_url
          });
        }

        if (run.conclusion !== "success") {
          return jsonResponse(200, {
            ok: false,
            state: "failed",
            message: "GitHub build failed: " + (run.conclusion || "unknown"),
            run_url: run.html_url
          });
        }

        const artifactsResponse = await fetch(
          `${API}/repos/${OWNER}/${REPO}/actions/runs/${run.id}/artifacts`,
          { headers }
        );

        if (!artifactsResponse.ok) {
          throw new Error("Could not find the APK artifact.");
        }

        const artifactsData = await artifactsResponse.json();

        const artifact = (artifactsData.artifacts || []).find(item =>
          item.name.startsWith("LT-APK-") && !item.expired
        );

        if (!artifact) {
          return jsonResponse(200, {
            ok: false,
            state: "failed",
            message: "Build finished, but the APK artifact was not found.",
            run_url: run.html_url
          });
        }

        return jsonResponse(200, {
          ok: true,
          state: "success",
          message: "APK build completed successfully!",
          run_id: run.id,
          run_url: run.html_url,
          artifact_id: artifact.id,
          artifact_name: artifact.name
        });
      }

      if (action === "download") {
        const artifactId = String(params.artifact_id || "");

        if (!/^\d+$/.test(artifactId)) {
          return jsonResponse(400, {
            error: "Invalid artifact ID."
          });
        }

        const downloadResponse = await fetch(
          `${API}/repos/${OWNER}/${REPO}/actions/artifacts/${artifactId}/zip`,
          {
            headers,
            redirect: "manual"
          }
        );

        const downloadUrl = downloadResponse.headers.get("location");

        if (
          downloadResponse.status !== 302 &&
          downloadResponse.status !== 301 &&
          downloadResponse.status !== 303
        ) {
          throw new Error("GitHub did not provide an artifact download link.");
        }

        if (!downloadUrl) {
          throw new Error("Artifact download link is missing.");
        }

        return jsonResponse(200, {
          ok: true,
          download_url: downloadUrl
        });
      }

      return jsonResponse(400, {
        error: "Invalid GET action."
      });
    }

    // POST: Upload website and start a new build
    if (event.httpMethod !== "POST") {
      return jsonResponse(405, {
        error: "Only POST and GET requests are allowed."
      });
    }

    const contentType =
      event.headers?.["content-type"] ||
      event.headers?.["Content-Type"];

    if (!contentType) {
      throw new Error("Request Content-Type is missing.");
    }

    const rawBody = Buffer.from(
      event.body || "",
      event.isBase64Encoded ? "base64" : "utf8"
    );

    const request = new Request("https://local.invalid", {
      method: "POST",
      headers: { "Content-Type": contentType },
      body: rawBody
    });

    const form = await request.formData();

    const file = form.get("website");
    const type = String(form.get("content_type") || "");
    const appName = String(form.get("app_name") || "").trim();
    const packageName = String(form.get("package_name") || "").trim();
    const versionName = String(form.get("version_name") || "").trim();

    if (
      !file ||
      typeof file.arrayBuffer !== "function" ||
      typeof file.name !== "string"
    ) {
      throw new Error("Website file is missing or invalid.");
    }

    if (!["html", "zip"].includes(type)) {
      throw new Error("Invalid website type.");
    }

    if (file.size > 7 * 1024 * 1024) {
      throw new Error("Maximum upload size is 7 MB.");
    }

    if (
      !appName ||
      appName.length > 40 ||
      !versionName ||
      versionName.length > 20
    ) {
      throw new Error("Invalid app name or version.");
    }

    if (
      !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(packageName)
    ) {
      throw new Error("Invalid Android package name.");
    }

    if (type === "html" && !/\.html?$/i.test(file.name)) {
      throw new Error("Please choose an HTML file.");
    }

    if (type === "zip" && !/\.zip$/i.test(file.name)) {
      throw new Error("Please choose a ZIP file.");
    }

    const content = Buffer.from(
      await file.arrayBuffer()
    ).toString("base64");

    const path =
      "build-input/" +
      (type === "html" ? "website.html" : "website.zip");

    const getUrl =
      `${API}/repos/${OWNER}/${REPO}/contents/${path}?ref=${BRANCH}`;

    const oldFile = await fetch(getUrl, { headers });

    let sha;

    if (oldFile.ok) {
      const oldData = await oldFile.json();
      sha = oldData.sha;
    } else if (oldFile.status !== 404) {
      throw new Error("GitHub file check failed.");
    }

    const upload = await fetch(
      `${API}/repos/${OWNER}/${REPO}/contents/${path}`,
      {
        method: "PUT",
        headers: {
          ...headers,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          message: "Upload website for APK build",
          content,
          branch: BRANCH,
          ...(sha ? { sha } : {})
        })
      }
    );

    if (!upload.ok) {
      throw new Error("GitHub website upload failed.");
    }

    // Record time before dispatch so the new run can be located.
    const acceptedAt = new Date().toISOString();

    const dispatch = await fetch(
      `${API}/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/dispatches`,
      {
        method: "POST",
        headers: {
          ...headers,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          ref: BRANCH,
          inputs: {
            content_type: type,
            app_name: appName,
            package_name: packageName,
            version_name: versionName
          }
        })
      }
    );

    if (!dispatch.ok) {
      throw new Error("GitHub workflow could not be started.");
    }

    return jsonResponse(200, {
      ok: true,
      message: "Build request accepted.",
      accepted_at: acceptedAt,
      actions_url: `https://github.com/${OWNER}/${REPO}/actions`
    });

  } catch (error) {
    return jsonResponse(500, {
      error: error.message || "Unexpected server error."
    });
  }
};
