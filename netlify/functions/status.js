
const OWNER = "jaydebbarua05-ship-it";
const REPO = "-LT-APK-Builder";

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
    const runId = event.queryStringParameters?.run_id;

    if (!token) throw new Error("GH_TOKEN is missing.");

    if (!/^\d+$/.test(runId || "")) {
      throw new Error("Valid Build ID is required.");
    }

    const apiHeaders = {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    };

    const runResponse = await fetch(
      `https://api.github.com/repos/${OWNER}/${REPO}/actions/runs/${runId}`,
      { headers: apiHeaders }
    );

    const run = await runResponse.json();

    if (!runResponse.ok) {
      throw new Error(run.message || "Could not get build status.");
    }

    let artifact = null;

    if (run.status === "completed" && run.conclusion === "success") {
      const artifactResponse = await fetch(
        `https://api.github.com/repos/${OWNER}/${REPO}/actions/runs/${runId}/artifacts`,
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
      artifact_id: artifact ? artifact.id : null,
      artifact_available: !!artifact
    });

  } catch (error) {
    return send(500, {
      success: false,
      message: error.message || "Status check failed."
    });
  }
};
