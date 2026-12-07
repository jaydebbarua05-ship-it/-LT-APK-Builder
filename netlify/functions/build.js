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
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: cors });

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: cors, body: "" };
  if (event.httpMethod !== "POST") return { statusCode: 405, headers: cors, body: JSON.stringify({error:"Method not allowed"}) };
  try {
    const token = process.env.GH_TOKEN;
    if (!token) return { statusCode: 500, headers: cors, body: JSON.stringify({error:"Netlify environment variable GH_TOKEN is missing."}) };

    const form = await (async () => {
      const raw = Buffer.from(event.body || "", event.isBase64Encoded ? "base64" : "utf8");
      const req = new Request("https://local.invalid", {
        method: "POST",
        headers: { "content-type": event.headers["content-type"] || event.headers["Content-Type"] },
        body: raw
      });
      return await req.formData();
    })();

    const file = form.get("website");
    const type = String(form.get("content_type") || "");
    const appName = String(form.get("app_name") || "").trim();
    const packageName = String(form.get("package_name") || "").trim();
    const versionName = String(form.get("version_name") || "").trim();

    if (!(file instanceof File)) return {statusCode:400,headers:cors,body:JSON.stringify({error:"Website file is missing."})};
    if (!["html","zip"].includes(type)) return {statusCode:400,headers:cors,body:JSON.stringify({error:"Invalid website type."})};
    if (file.size > 7 * 1024 * 1024) return {statusCode:413,headers:cors,body:JSON.stringify({error:"Maximum upload size is 7 MB."})};
    if (!appName || appName.length > 40 || !versionName || versionName.length > 20) return {statusCode:400,headers:cors,body:JSON.stringify({error:"Invalid app name or version."})};
    if (!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(packageName)) return {statusCode:400,headers:cors,body:JSON.stringify({error:"Invalid Android package name."})};
    if (type === "html" && !/\.html?$/i.test(file.name)) return {statusCode:400,headers:cors,body:JSON.stringify({error:"Choose an .html file."})};
    if (type === "zip" && !/\.zip$/i.test(file.name)) return {statusCode:400,headers:cors,body:JSON.stringify({error:"Choose a .zip file."})};

    const headers = { Authorization: `Bearer ${token}`, Accept:"application/vnd.github+json", "X-GitHub-Api-Version":"2022-11-28" };
    const content = Buffer.from(await file.arrayBuffer()).toString("base64");
    const path = "build-input/" + (type === "html" ? "website.html" : "website.zip");
    const getUrl = `${API}/repos/${OWNER}/${REPO}/contents/${path}?ref=${BRANCH}`;
    const old = await fetch(getUrl, {headers});
    let sha;
    if (old.ok) { const item = await old.json(); sha = item.sha; }
    else if (old.status !== 404) throw new Error("Could not check existing upload in GitHub: " + await old.text());

    const put = await fetch(`${API}/repos/${OWNER}/${REPO}/contents/${path}`, {
      method:"PUT", headers:{...headers,"Content-Type":"application/json"},
      body:JSON.stringify({message:"Upload website for APK build",content,branch:BRANCH,...(sha?{sha}:{})})
    });
    if (!put.ok) throw new Error("GitHub upload failed: " + (await put.text()).slice(0,500));

    const dispatch = await fetch(`${API}/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
      method:"POST",headers:{...headers,"Content-Type":"application/json"},
      body:JSON.stringify({ref:BRANCH,inputs:{content_type:type,app_name:appName,package_name:packageName,version_name:versionName}})
    });
    if (!dispatch.ok) throw new Error("GitHub workflow dispatch failed: " + (await dispatch.text()).slice(0,500));
    return {statusCode:200,headers:cors,body:JSON.stringify({ok:true,actions_url:`https://github.com/${OWNER}/${REPO}/actions`})};
  } catch (e) {
    return {statusCode:500,headers:cors,body:JSON.stringify({error:e.message || "Unexpected server error."})};
  }
};