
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

function safePackageName(value) {
  return /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(value);
}

function validVersion(value) {
  return /^\d+(\.\d+){0,2}$/.test(value);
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
            message: "Valid since timestamp required."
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
          return response(200, {
            ok: true,
            status: "waiting",
            message: "Waiting for build..."
          });
        }

        if (run.status !== "completed") {
          return response(200, {
            ok: true,
            status: run.status,
            message: "APK is building...",
            run_url: run.html_url
          });
        }

        if (run.conclusion !== "success") {
          return response(200, {
            ok: true,
            status: "failed",
            message: "Build failed.",
            run_url: run.html_url
          });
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
          return response(200, {
            ok: true,
            status: "failed",
            message: "APK artifact not found.",
            run_url: run.html_url
          });
        }

        return response(200, {
          ok: true,
          status: "success",
          message: "APK ready.",
          run_id: run.id,
          run_url: run.html_url,
          artifact_id: artifact.id
        });
      }

      if (params.action === "download") {
        const id = String(params.artifact_id || "");

        if (!/^\d+$/.test(id)) {
          return response(400, {
            ok: false,
            message: "Invalid artifact ID."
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
        message: "Invalid GET action."
      });
    }

    // WEBSITE UPLOAD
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

    const type = String(form.get("content_type") || "");
    const appName = String(form.get("app_name") || "").trim();
    const packageName = String(form.get("package_name") || "").trim();
    const versionName = String(form.get("version_name") || "").trim();

    const allowedTypes = ["html", "code", "zip", "url"];

    if (!allowedTypes.includes(type)) {
      throw new Error("Invalid website type.");
    }

    if (!appName || appName.length > 40) {
      throw new Error("Invalid app name.");
    }

    if (!safePackageName(packageName)) {
      throw new Error("Invalid package name.");
    }

    if (!validVersion(versionName) || versionName.length > 20) {
      throw new Error("Invalid version.");
    }

    let fileBytes;
    let fileName;

    if (type === "html" || type === "zip") {
      const file = form.get("website");

      if (!file || typeof file.arrayBuffer !== "function") {
        throw new Error("Website file missing.");
      }

      if (file.size === 0 || file.size > 7 * 1024 * 1024) {
        throw new Error("File must be between 1 byte and 7 MB.");
      }

      fileName = file.name || "";

      if (type === "html" && !/\.html?$/i.test(fileName)) {
        throw new Error("Select an HTML file.");
      }

      if (type === "zip" && !/\.zip$/i.test(fileName)) {
        throw new Error("Select a ZIP file.");
      }

      fileBytes = Buffer.from(await file.arrayBuffer());

      if (type === "html") {
        const html = fileBytes.toString("utf8");

        if (!/<html[\s>]/i.test(html) &&
            !/<!doctype html/i.test(html)) {
          throw new Error("Invalid HTML document.");
        }
      }
    }

    if (type === "code") {
      const html = String(form.get("html_code") || "");

      if (!html.trim() || html.length > 5 * 1024 * 1024) {
        throw new Error("HTML code is empty or too large.");
      }

      if (!/<html[\s>]/i.test(html) &&
          !/<!doctype html/i.test(html)) {
        throw new Error("Invalid HTML code.");
      }

      fileBytes = Buffer.from(html, "utf8");
      fileName = "website.html";
    }

    if (type === "url") {
      const websiteUrl = String(form.get("website_url") || "").trim();

      let parsed;

      try {
        parsed = new URL(websiteUrl);
      } catch {
        throw new Error("Invalid website URL.");
      }

      if (parsed.protocol !== "https:") {
        throw new Error("Only HTTPS website URLs are allowed.");
      }

      if (parsed.username || parsed.password) {
        throw new Error("URL credentials are not allowed.");
      }

      return response(400, {
        ok: false,
        message: "URL packaging is not enabled yet. It needs a separate secure website download step in the GitHub workflow."
      });
    }

    const path = type === "zip"
      ? "build-input/website.zip"
      : "build-input/website.html";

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
          content: fileBytes.toString("base64"),
          branch: BRANCH,
          ...(sha ? { sha } : {})
        })
      }
    );

    if (!upload.ok) {
      throw new Error("GitHub website upload failed.");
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
            content_type: type === "code" ? "html" : type,
            app_name: appName,
            package_name: packageName,
            version_name: versionName
          }
        })
      }
    );

    if (!dispatch.ok) {
      throw new Error("GitHub workflow start failed.");
    }

    return response(200, {
      ok: true,
      message: "Website uploaded and APK build started.",
      accepted_at: acceptedAt,
      actions_url: `https://github.com/${OWNER}/${REPO}/actions`
    });

  } catch (error) {
    return response(500, {
      ok: false,
      message: error.message || "Unexpected server error."
    });
  }
};
