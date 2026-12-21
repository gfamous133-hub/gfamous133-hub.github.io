// One backend process is sufficient for the Render Free instance.
// Avoid four clustered workers competing for the small memory allocation.
module.exports = {
  apps: [{
    name: "gfamous-mineral-market-api",
    script: "/usr/src/app/build/index.js",
    exec_mode: "fork",
    instances: 1,
  }]
};
