
const OWNER = "jaydebbarua05-ship-it";
const REPO = "-LT-APK-Builder";
const BRANCH = "main";
const WORKFLOW = "build-apk.yml";
const API = "https://api.github.com";

const crypto = require("crypto");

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

function cleanFileName(value) {
  const name = String(value || "")
    .split(/[\\/]/)
    .pop()
    .replace(/[^A-Za-z0-9._-]/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 100);

  if (!name || name === "." || name === "..") {
    throw new Error("Invalid image filename.");
  }

  return name;
}

function githubContentUrl(path) {
  const encoded = path
    .split("/")
    .map(encodeURIComponent)
    .join("/");

  return `${API}/repos/${OWNER}/${REPO}/contents/${encoded}`;
}

async function uploadToGitHub(path, bytes, headers, message) {
  const upload = await fetch(githubContentUrl(path), {
    method: "PUT",
    headers: {
      ...headers,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      message,
      content: bytes.toString("base64"),
      branch: BRANCH
    })
  });

  if (!upload.ok) {
    const detail = await upload.text();
    throw new Error(
      `GitHub upload failed (${upload.status}): ${detail.slice(0, 400)}`
    );
  }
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

    // BUILD STATUS AND APK DOWNLOAD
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

    // READ WEBSITE UPLOAD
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

    // Keep the complete request within a conservative server limit.
    if (rawBody.length > 5 * 1024 * 1024) {
      throw new Error("Total upload must not exceed 5 MB.");
    }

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

    // A unique directory prevents uploads from overwriting
    // another build's website files.
    const buildId = crypto.randomUUID().replace(/-/g, "");
    const basePath = `build-input/${buildId}`;

    let websiteBytes = null;
    let websiteUrl = "";

    // SINGLE HTML FILE
    if (type === "html") {
      const file = form.get("website");

      if (!file || typeof file.arrayBuffer !== "function") {
        throw new Error("Website file missing.");
      }

      if (file.size === 0 || file.size > 5 * 1024 * 1024) {
        throw new Error("HTML file must be between 1 byte and 5 MB.");
      }

      if (!/\.html?$/i.test(file.name || "")) {
        throw new Error("Select an HTML file.");
      }

      websiteBytes = Buffer.from(await file.arrayBuffer());

      const html = websiteBytes.toString("utf8");

      if (!/<html[\s>]/i.test(html) &&
          !/<!doctype html/i.test(html)) {
        throw new Error("Invalid HTML document.");
      }
    }

    // HTML CODE
    if (type === "code") {
      const html = String(form.get("html_code") || "");

      if (!html.trim() || Buffer.byteLength(html, "utf8") > 5 * 1024 * 1024) {
        throw new Error("HTML code is empty or too large.");
      }

      if (!/<html[\s>]/i.test(html) &&
          !/<!doctype html/i.test(html)) {
        throw new Error("Invalid HTML code.");
      }

      websiteBytes = Buffer.from(html, "utf8");
    }

    // ZIP WEBSITE
    if (type === "zip") {
      const file = form.get("website");

      if (!file || typeof file.arrayBuffer !== "function") {
        throw new Error("ZIP website file missing.");
      }

      if (file.size === 0 || file.size > 5 * 1024 * 1024) {
        throw new Error("ZIP file must be between 1 byte and 5 MB.");
      }

      if (!/\.zip$/i.test(file.name || "")) {
        throw new Error("Select a ZIP file.");
      }

      websiteBytes = Buffer.from(await file.arrayBuffer());
    }

    // WEBSITE URL
    if (type === "url") {
      websiteUrl = String(form.get("website_url") || "").trim();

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

      if (websiteUrl.length > 2000) {
        throw new Error("Website URL is too long.");
      }
    }

    // UPLOAD WEBSITE FILE
    if (websiteBytes) {
      const path = type === "zip"
        ? `${basePath}/website.zip`
        : `${basePath}/website.html`;

      await uploadToGitHub(
        path,
        websiteBytes,
        headers,
        `Upload ${type} website for APK build`
      );
    }

    // UPLOAD IMAGES
    const images = form.getAll("images").filter(
      file => file && typeof file.arrayBuffer === "function"
    );

    if (images.length > 10) {
      throw new Error("Maximum 10 images are allowed.");
    }

    const usedNames = new Set();
    let imageTotal = 0;

    for (const image of images) {
      if (!image.size || !image.type.startsWith("image/")) {
        throw new Error("Invalid image file.");
      }

      imageTotal += image.size;

      if (imageTotal > 5 * 1024 * 1024) {
        throw new Error("Total image size must not exceed 5 MB.");
      }

      const fileName = cleanFileName(image.name);

      if (usedNames.has(fileName.toLowerCase())) {
        throw new Error("Two images have the same filename.");
      }

      usedNames.add(fileName.toLowerCase());

      const imageBytes = Buffer.from(await image.arrayBuffer());

      await uploadToGitHub(
        `${basePath}/images/${fileName}`,
        imageBytes,
        headers,
        `Upload image ${fileName} for APK build`
      );
    }

    // START GITHUB ACTION
    const acceptedAt = new Date().toISOString();

    const dispatchInputs = {
      content_type: type === "code" ? "html" : type,
      app_name: appName,
      package_name: packageName,
      version_name: versionName,
      build_id: buildId,
      website_url: websiteUrl
    };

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
          inputs: dispatchInputs
        })
      }
    );

    if (!dispatch.ok) {
      const detail = await dispatch.text();
      throw new Error(
        `GitHub workflow start failed (${dispatch.status}): ${detail.slice(0, 400)}`
      );
    }

    return response(200, {
      ok: true,
      message: "Website uploaded and APK build started.",
      build_id: buildId,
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
