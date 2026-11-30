import clientPromise from "@/lib/mongodb";
import {
  assertPerformanceCollectionReady, performanceCollection, performanceIndexes, performanceValidator,
} from "@/models/PortfolioPerformanceSnapshot";

async function main() {
  const client = await clientPromise;
  try {
    const db = client.db();
    if (db.databaseName !== "PortfolioTrack") throw new Error("成果快照只允許配置在 PortfolioTrack");
    await db.command({ ping: 1 });
    const target = { name: performanceCollection };
    const existing = await db.listCollections(target, { nameOnly: false }).next();
    if (!process.argv.includes("--apply")) {
      console.log(JSON.stringify({
        database: db.databaseName, collection: performanceCollection, exists: Boolean(existing),
        proposedValidator: performanceValidator, proposedIndexes: performanceIndexes,
      }, null, 2));
      return;
    }
    if (!existing) {
      const collection = await db.createCollection(performanceCollection, {
        validator: performanceValidator, validationLevel: "strict", validationAction: "error",
      });
      await collection.createIndexes(performanceIndexes);
    }
    await assertPerformanceCollectionReady();
    console.log("成果快照 collection 與索引已驗證。");
  } finally {
    await client.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.name : "UnknownError", "成果快照設定失敗，請先用唯讀模式核對現況");
  process.exitCode = 1;
});
