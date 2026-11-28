module.exports = {
  packagerConfig: {
    asar: false,
    icon: "./icon",
    executableName: "SSAITArcheryAnalysis",
  },
  makers: [
    {
      name: "@electron-forge/maker-squirrel",
      config: {
        name: "SSAITArcheryAnalysis",
        authors: "Sanjeeva Singh Archery Institute Trust",
        description: "Offline archery shot analysis",
      },
    },
  ],
};
