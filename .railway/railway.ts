import { defineRailway, project, service } from "railway/iac";
// Preview with `railway config plan`, then `railway config apply`. Settings such as MAX_ROOMS live on Railway: server/README.md lists them.
export const partial = "root-rumble";
export default defineRailway(() => {
  const rootRumble = service("root-rumble", {
    // No source on purpose: this site is off, and connecting the repo here would start it again on a push.
    build: {
      buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "Dockerfile",
      // for when a repo is connected: a deploy ends running matches, so docs and tests alone do not cause one
      watchPatterns: ["/src/**", "/server/**", "!/server/README.md", "/index.html", "/package.json", "/package-lock.json", "/tsconfig.json", "/vite.config.ts", "/Dockerfile"],
    },
    healthcheck: "/healthz",
    healthcheckTimeout: 60,
    // exactly one copy: gardens live in memory, so a second one would split friends up
    replicas: { "us-east4-eqdc4a": 1 },
    deploy: { restartPolicyType: "ALWAYS", overlapSeconds: 0, drainingSeconds: 5 },
  });

  return project("root-rumble", {
    variables: { managed: false },
    resources: [rootRumble],
  });
});
