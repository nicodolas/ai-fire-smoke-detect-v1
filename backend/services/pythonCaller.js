import { spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function detectFire(imagePath) {
  return new Promise((resolve, reject) => {
    const scriptPath = path.join(__dirname, "../model/detect.py");
    const py = spawn("python3", [scriptPath, imagePath]);

    let result = "";
    let errorOutput = "";

    py.stdout.on("data", (data) => {
      result += data.toString();
    });

    py.stderr.on("data", (err) => {
      errorOutput += err.toString();
    });

    py.on("close", (code) => {
      if (code !== 0 || errorOutput) {
        console.error("[PYTHON ERROR]", errorOutput);
        return reject(
          new Error(
            `Python script exited with code ${code}. Error: ${errorOutput}`
          )
        );
      }

      try {
        const parsed = JSON.parse(result);
        resolve(parsed);
      } catch (e) {
        console.error("[JSON PARSE ERROR]", result);
        reject(new Error("Failed to parse JSON from Python output"));
      }
    });
  });
}
