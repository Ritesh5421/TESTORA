export default function App() {
  return (
    <main className="min-h-screen bg-[#080c11] px-6 py-16 text-zinc-100">
      <div className="mx-auto max-w-5xl">
        <p className="font-mono text-xs uppercase tracking-[0.3em] text-emerald-400">
          Website Testing Agent
        </p>
        <h1 className="mt-5 max-w-3xl text-5xl font-semibold tracking-tight">Foundation ready.</h1>
        <p className="mt-5 max-w-2xl text-lg leading-8 text-zinc-400">
          The monorepo, shared contracts, deterministic rule catalog and verification tooling are in
          place. The dashboard and testing engine are implemented in the next phases.
        </p>
        <div className="mt-10 grid gap-4 sm:grid-cols-3">
          {[
            ['Contracts', 'Types, schemas, rules and events'],
            ['Engine', 'Playwright crawling and checks'],
            ['API', 'Persistence, orchestration and MCP'],
          ].map(([title, description]) => (
            <section
              key={title}
              className="rounded-xl border border-emerald-400/10 bg-[#0e151c] p-5"
            >
              <h2 className="font-medium text-emerald-300">{title}</h2>
              <p className="mt-2 text-sm leading-6 text-zinc-400">{description}</p>
            </section>
          ))}
        </div>
        <p className="mt-10 font-mono text-xs text-zinc-600">
          Deterministic · Local-first · No LLM runtime dependency
        </p>
      </div>
    </main>
  );
}
