
const OWNER = "jaydebbarua05-ship-it";
const REPO = "-LT-APK-Builder";
const BRANCH = "main";
const WORKFLOW = "build-apk.yml";
const API = "https://api.github.com";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};

function response(statusCode, data) {
  return {
    statusCode,
    headers: cors,
    body: JSON.stringify(data)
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

  if (event.httpMethod !== "POST") {
    return response(405, {
      error: "Only POST requests are allowed."
    });
  }

  try {
    const token = process.env.GH_TOKEN;

    if (!token) {
      throw new Error(
        "GH_TOKEN is missing in Netlify environment variables."
      );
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

    const request = new Request(
      "https://local.invalid",
      {
        method: "POST",
        headers: {
          "Content-Type": contentType
        },
        body: rawBody
      }
    );

    const form = await request.formData();

    const file = form.get("website");
    const type = String(form.get("content_type") || "");
    const appName = String(form.get("app_name") || "").trim();
    const packageName = String(form.get("package_name") || "").trim();
    const versionName = String(form.get("version_name") || "").trim();

    // Check uploaded file without relying on global File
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

    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    };

    // Upload website to GitHub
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
      const errorText = await oldFile.text();
      throw new Error(
        "GitHub file check failed: " + errorText.slice(0, 500)
      );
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
      const errorText = await upload.text();
      throw new Error(
        "GitHub upload failed: " + errorText.slice(0, 500)
      );
    }

    // Start GitHub Actions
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
      const errorText = await dispatch.text();
      throw new Error(
        "GitHub workflow dispatch failed: " +
        errorText.slice(0, 500)
      );
    }

    return response(200, {
      ok: true,
      message: "Build request accepted.",
      actions_url:
        `https://github.com/${OWNER}/${REPO}/actions`
    });

  } catch (error) {
    return response(500, {
      error: error.message || "Unexpected server error."
    });
  }
};
