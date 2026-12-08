
const OWNER = "jaydebbarua05-ship-it";
const REPO = "-LT-APK-Builder";
const BRANCH = "main";
const WORKFLOW = "build-apk.yml";
const API = "https://api.github.com";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Max-Age": "86400"
};

function response(statusCode, data) {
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

function ghHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28"
  };
}

function result(state, message, extra = {}) {
  return {
    ok: true,
    state,
    status: state,
    message,
    ...extra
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
    if (!["GET", "POST"].includes(event.httpMethod)) {
      return response(405, {
        ok: false,
        error: "POST or GET required.",
        message: "POST or GET required."
      });
    }

    const token = process.env.GH_TOKEN;

    if (!token) {
      throw new Error("GH_TOKEN missing in Netlify.");
    }

    const headers = ghHeaders(token);

    // BUILD STATUS AND DOWNLOAD
    if (event.httpMethod === "GET") {
      const params = event.queryStringParameters || {};

      if (params.action === "status") {
        const sinceTime = Date.parse(params.since || "");

        if (!Number.isFinite(sinceTime)) {
          return response(400, {
            ok: false,
            error: "Valid since timestamp required."
          });
        }

        const r = await fetch(
          `${API}/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/runs?branch=${BRANCH}&event=workflow_dispatch&per_page=20`,
          { headers }
        );

        if (!r.ok) {
          throw new Error("Cannot read GitHub build status.");
        }

        const data = await r.json();

        const run = (data.workflow_runs || [])
          .filter(x =>
            Date.parse(x.created_at) >= sinceTime - 30000
          )
          .sort((a, b) =>
            Date.parse(b.created_at) - Date.parse(a.created_at)
          )[0];

        if (!run) {
          return response(200, result(
            "waiting",
            "Waiting for build..."
          ));
        }

        if (run.status !== "completed") {
          return response(200, result(
            run.status,
            "APK is building...",
            { run_url: run.html_url }
          ));
        }

        if (run.conclusion !== "success") {
          return response(200, result(
            "failed",
            "Build failed. Open GitHub Actions to see the error.",
            { run_url: run.html_url }
          ));
        }

        const ar = await fetch(
          `${API}/repos/${OWNER}/${REPO}/actions/runs/${run.id}/artifacts`,
          { headers }
        );

        if (!ar.ok) {
          throw new Error("Cannot read APK artifact.");
        }

        const ad = await ar.json();

        const artifact = (ad.artifacts || []).find(
          x => x.name.startsWith("LT-APK-") && !x.expired
        );

        if (!artifact) {
          return response(200, result(
            "failed",
            "APK artifact not found.",
            { run_url: run.html_url }
          ));
        }

        return response(200, result(
          "success",
          "APK ready.",
          {
            run_id: run.id,
            run_url: run.html_url,
            artifact_id: artifact.id,
            artifact_name: artifact.name
          }
        ));
      }

      if (params.action === "download") {
        const id = String(params.artifact_id || "");

        if (!/^\d+$/.test(id)) {
          return response(400, {
            ok: false,
            error: "Invalid artifact ID."
          });
        }

        const r = await fetch(
          `${API}/repos/${OWNER}/${REPO}/actions/artifacts/${id}/zip`,
          {
            headers,
            redirect: "manual"
          }
        );

        const url = r.headers.get("location");

        if (![301, 302, 303].includes(r.status) || !url) {
          throw new Error("Artifact download link unavailable.");
        }

        return response(200, {
          ok: true,
          download_url: url
        });
      }

      return response(400, {
        ok: false,
        error: "Invalid GET action."
      });
    }

    // WEBSITE UPLOAD AND BUILD
    const contentType =
      event.headers?.["content-type"] ||
      event.headers?.["Content-Type"];

    if (!contentType ||
        !contentType.toLowerCase().includes("multipart/form-data")) {
      throw new Error("Please send a multipart form.");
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
      throw new Error("Website file missing.");
    }

    if (!["html", "zip"].includes(type)) {
      throw new Error("Invalid website type.");
    }

    if (file.size === 0 || file.size > 7 * 1024 * 1024) {
      throw new Error("File must be between 1 byte and 7 MB.");
    }

    if (!appName || appName.length > 40) {
      throw new Error("Invalid app name.");
    }

    if (!versionName || versionName.length > 20) {
      throw new Error("Invalid version.");
    }

    if (!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(packageName)) {
      throw new Error("Invalid package name.");
    }

    if (type === "html" && !/\.html?$/i.test(file.name)) {
      throw new Error("Select an HTML file.");
    }

    if (type === "zip" && !/\.zip$/i.test(file.name)) {
      throw new Error("Select a ZIP file.");
    }

    const bytes = Buffer.from(await file.arrayBuffer());

    if (type === "html") {
      const html = bytes.toString("utf8");

      if (!/<html[\s>]/i.test(html) &&
          !/<!doctype html/i.test(html)) {
        throw new Error("Selected file does not look like an HTML page.");
      }
    }

    const path = type === "html"
      ? "build-input/website.html"
      : "build-input/website.zip";

    const old = await fetch(
      `${API}/repos/${OWNER}/${REPO}/contents/${path}?ref=${BRANCH}`,
      { headers }
    );

    let sha;

    if (old.ok) {
      sha = (await old.json()).sha;
    } else if (old.status !== 404) {
      throw new Error("Cannot check existing upload.");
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
          content: bytes.toString("base64"),
          branch: BRANCH,
          ...(sha ? { sha } : {})
        })
      }
    );

    if (!upload.ok) {
      const detail = await upload.text();
      throw new Error(
        "GitHub upload failed: " + detail.slice(0, 300)
      );
    }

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
      const detail = await dispatch.text();
      throw new Error(
        "Workflow start failed: " + detail.slice(0, 300)
      );
    }

    return response(200, {
      ok: true,
      message: "Website uploaded and APK build started.",
      accepted_at: acceptedAt,
      actions_url:
        `https://github.com/${OWNER}/${REPO}/actions`
    });

  } catch (error) {
    return response(500, {
      ok: false,
      error: error.message || "Unexpected server error.",
      message: error.message || "Unexpected server error."
    });
  }
};
