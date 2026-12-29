import { GetParameterCommand, ParameterNotFound, PutParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import type { SessionVault } from "./session-sync.ts";

export function parameterVault(name: string): SessionVault {
  const client = new SSMClient({ region: process.env.AWS_REGION || "sa-east-1" });
  return {
    async read() {
      try {
        const { Parameter } = await client.send(new GetParameterCommand({ Name: name, WithDecryption: true }));
        return Parameter?.Value && Parameter.Version ? { value: Parameter.Value, version: Parameter.Version } : null;
      } catch (error) {
        if (error instanceof ParameterNotFound) return null;
        throw error;
      }
    },
    async write(value) {
      const { Version } = await client.send(
        // A session is close to the 4 KB of a standard parameter, so it may grow into an advanced one.
        new PutParameterCommand({ Name: name, Value: value, Type: "SecureString", Overwrite: true, Tier: "Intelligent-Tiering" }),
      );
      if (!Version) throw new Error("The session copy was not confirmed");
      return Version;
    },
  };
}
