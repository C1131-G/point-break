const path = require("node:path");

const icon = path.join(__dirname, "icon.ico");

module.exports = {
  packagerConfig: {
    asar: false,
    icon,
    executableName: "SSAITArcheryAnalysis",
  },
  makers: [
    {
      name: "@electron-forge/maker-squirrel",
      config: {
        name: "SSAITArcheryAnalysis",
        authors: "Sanjeeva Singh Archery Institute Trust",
        description: "Offline archery shot analysis",
        iconUrl:
          "https://raw.githubusercontent.com/C1131-G/point-break/main/desktop/icon.ico",
        setupIcon: icon,
      },
    },
  ],
};
