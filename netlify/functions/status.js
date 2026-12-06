
const OWNER = "jaydebbarua05-ship-it";
const REPO = "-LT-APK-Builder";
const WORKFLOW = "build-apk.yml";

exports.handler = async function (event) {
  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS"
  };

  const send = (statusCode, data) => ({
    statusCode,
    headers,
    body: JSON.stringify(data)
  });

  if (event.httpMethod === "OPTIONS") {
    return send(200, { success: true });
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

    const apiHeaders = {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    };

    const response = await fetch(
      `https://api.github.com/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/runs?event=workflow_dispatch&branch=main&per_page=1`,
      { headers: apiHeaders }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.message || "Could not get build status.");
    }

    const run = data.workflow_runs?.[0];

    if (!run) {
      return send(200, {
        success: true,
        status: "not_started",
        message: "No build has started yet."
      });
    }

    let artifact = null;

    if (run.status === "completed" && run.conclusion === "success") {
      const artifactResponse = await fetch(
        `https://api.github.com/repos/${OWNER}/${REPO}/actions/runs/${run.id}/artifacts`,
        { headers: apiHeaders }
      );

      const artifactData = await artifactResponse.json();

      if (!artifactResponse.ok) {
        throw new Error(artifactData.message || "Could not get APK artifact.");
      }

      artifact = (artifactData.artifacts || []).find(
        item => item.name === "LT-APK-Builder-APK" && !item.expired
      ) || null;
    }

    return send(200, {
      success: true,
      run_id: run.id,
      status: run.status,
      conclusion: run.conclusion,
      message: run.status === "completed"
        ? (run.conclusion === "success"
            ? "APK build completed successfully."
            : "APK build failed.")
        : "APK build is running.",
      run_url: run.html_url,
      artifact_id: artifact ? artifact.id : null,
      artifact_name: artifact ? artifact.name : null,
      artifact_available: !!artifact
    });

  } catch (error) {
    return send(500, {
      success: false,
      message: error.message || "Status check failed."
    });
  }
};

