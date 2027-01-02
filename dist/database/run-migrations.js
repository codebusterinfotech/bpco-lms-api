"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
require("reflect-metadata");
const data_source_1 = __importDefault(require("./data-source"));
async function run() {
    await data_source_1.default.initialize();
    try {
        const applied = await data_source_1.default.runMigrations();
        if (applied.length === 0) {
            console.log('ℹ️  No pending migrations.');
        }
        else {
            console.log(`✅ Applied ${applied.length} migration(s): ${applied
                .map((m) => m.name)
                .join(', ')}`);
        }
    }
    finally {
        await data_source_1.default.destroy();
    }
}
run().catch((err) => {
    console.error('❌ migration run failed:', err);
    process.exit(1);
});
//# sourceMappingURL=run-migrations.js.map