

const OWNER = "jaydebbarua05-ship-it";
const REPO = "-LT-APK-Builder";

exports.handler = async function (event) {
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS"
  };

  const send = (statusCode, data) => ({
    statusCode,
    headers: {
      ...headers,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(data)
  });

  if (event.httpMethod === "OPTIONS") {
    return {
      statusCode: 200,
      headers,
      body: ""
    };
  }

  if (event.httpMethod !== "GET") {
    return send(405, {
      success: false,
      message: "Only GET requests are allowed."
    });
  }

  try {
    const token = process.env.GH_TOKEN;

    if (!token) {
      throw new Error("GH_TOKEN is missing.");
    }

    const artifactId = event.queryStringParameters?.artifact_id;

    if (!/^\d+$/.test(artifactId || "")) {
      throw new Error("Invalid artifact ID.");
    }

    const apiHeaders = {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    };

    const artifactResponse = await fetch(
      `https://api.github.com/repos/${OWNER}/${REPO}/actions/artifacts/${artifactId}`,
      { headers: apiHeaders }
    );

    const artifact = await artifactResponse.json();

    if (!artifactResponse.ok) {
      throw new Error(artifact.message || "Could not find APK artifact.");
    }

    if (
      artifact.name !== "LT-APK-Builder-APK" ||
      artifact.expired ||
      artifact.size_in_bytes <= 0
    ) {
      throw new Error("APK artifact is unavailable or expired.");
    }

    const downloadResponse = await fetch(
      `https://api.github.com/repos/${OWNER}/${REPO}/actions/artifacts/${artifactId}/zip`,
      {
        method: "GET",
        headers: apiHeaders,
        redirect: "manual"
      }
    );

    if (downloadResponse.status !== 302) {
      throw new Error("GitHub did not provide the download link.");
    }

    const downloadUrl = downloadResponse.headers.get("location");

    if (!downloadUrl || !downloadUrl.startsWith("https://")) {
      throw new Error("Invalid download link.");
    }

    return {
      statusCode: 302,
      headers: {
        ...headers,
        Location: downloadUrl,
        "Cache-Control": "no-store"
      },
      body: ""
    };

  } catch (error) {
    return send(500, {
      success: false,
      message: error.message || "APK download failed."
    });
  }
};
