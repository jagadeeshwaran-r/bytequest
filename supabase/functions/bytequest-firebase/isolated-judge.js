/**
 * Dedicated Judge0 transport and trusted-side verdict verification.
 * No learner code executes inside the Edge Function. Expected values and labels
 * never enter the generated program or execution request.
 * @module isolated-judge
 */
import { javaLiteral } from "./domain/judge.js";
import { javaInputStructures, requiresJavaStructures } from "./domain/java-structures.js";
import { buildNativeProgram, nativeResults } from "./domain/languages.js";

const LANGUAGES = ["java", "python", "c", "cpp"];
const NATIVE_TYPES = new Set(["int", "int[]", "String", "boolean"]);
const JAVA_TYPES = new Set([...NATIVE_TYPES, "int[][]", "ListNode", "TreeNode"]);
const MAX_SOURCE = 300000;
const MAX_REPLY = 256 * 1024;
const MAX_CASES = 500;
const PUBLIC_HOSTS = new Set(["ce.judge0.com", "extra-ce.judge0.com", "api.judge0.com", "judge0-ce.p.rapidapi.com", "judge0-extra-ce.p.rapidapi.com"]);
const unavailable = () => ({
  accepted: false, status: "unavailable", retryable: true,
  message: "The isolated judge is temporarily unavailable. Your code is saved; no verified result was recorded.",
});
const rejected = (status) => ({
  accepted: false, status,
  message: ({
    compile_error: "Compilation failed in the isolated judge. Check your code using Run.",
    runtime_error: "Execution failed in the isolated judge.",
    wrong_answer: "The submission did not pass every required test.",
    time_limit_exceeded: "The submission exceeded the execution time limit.",
  })[status],
});

function encode(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

function decode(text) {
  if (typeof text !== "string" || text.length > MAX_REPLY) throw Error("Invalid output");
  return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(text), ch => ch.charCodeAt(0)));
}

/**
 * Build output-only harnesses. Only arguments, not expected outputs, are
 * available to the untrusted process. A suite runs in one sandbox submission;
 * cases in a suite share a process and are not adversarial contest isolation.
 */
export function isolatedProgram(source, problem, cases, language) {
  if (typeof source !== "string" || !source.trim() || source.length > 60000 ||
      !LANGUAGES.includes(language) || !Array.isArray(cases) || !cases.length ||
      cases.length > MAX_CASES || !Array.isArray(problem?.params) ||
      !/^[A-Za-z_][A-Za-z0-9_]*$/.test(problem.method)) throw Error("Invalid suite");
  const supported = language === "java" ? JAVA_TYPES : NATIVE_TYPES;
  if (!supported.has(problem.returns) || problem.returns === "TreeNode" ||
      problem.params.some(p => !supported.has(p.type)) ||
      (language !== "java" && requiresJavaStructures(problem)) ||
      (problem.normalize && !["sort-int", "listnode-index"].includes(problem.normalize))) throw Error("Unsupported contract");
  const inputs = cases.map(c => {
    if (!Array.isArray(c?.args) || c.args.length !== problem.params.length || !Object.hasOwn(c, "expected")) throw Error("Invalid case");
    c.args.forEach((arg, index) => javaLiteral(arg, problem.params[index].type));
    return { args: c.args };
  });
  let program;
  if (language !== "java") {
    program = buildNativeProgram(source, problem, inputs, language);
  } else {
    const imports = (source.match(/^\s*import\s+[^;]+;\s*$/gm) || []).join("\n");
    const solution = source.replace(/^\s*import\s+[^;]+;\s*$/gm, "").replace(/public\s+class\s+Solution\b/, "class Solution");
    // Construct Java lines with JSON-string escaping, rather than interpolating
    // private expected outputs into executable source.
    const statements = inputs.map((c, index) => {
      let call = "new Solution()." + problem.method + "(" + c.args.map((v,i) => javaLiteral(v, problem.params[i].type)).join(",") + ")";
      if (problem.normalize === "listnode-index") call = "ListHelper.indexOfReturned(" + javaLiteral(c.args[0], "ListNode") + ", head -> new Solution()." + problem.method + "(head))";
      else if (problem.returns === "ListNode") call = "ListHelper.toArray(" + call + ")";
      return "System.out.println(" + JSON.stringify("\n__BYTEQUEST_CASE_" + index + '__{"ok":true,"actual":') + " + repr(" + call + ') + "}");';
    }).join("\n");
    program = imports + "\n" + javaInputStructures(problem) + "\n" + solution + "\npublic class Main {\n" +
      'static String repr(Object x) { if (x == null) return "null"; if (x.getClass().isArray()) { StringBuilder b=new StringBuilder("["); for(int i=0;i<java.lang.reflect.Array.getLength(x);i++){if(i>0)b.append(",");b.append(repr(java.lang.reflect.Array.get(x,i)));}return b.append("]").toString();} if(x instanceof String){StringBuilder b=new StringBuilder();b.append((char)34);for(char c:((String)x).toCharArray()){if(c==34||c==92)b.append((char)92).append(c);else if(c<32)b.append((char)92).append("u").append(String.format("%04x",(int)c));else b.append(c);}return b.append((char)34).toString();}return String.valueOf(x);}\n' +
      "public static void main(String[] args) throws Exception {\n" + statements + "\n}}\n";
  }
  if (new TextEncoder().encode(program).length > MAX_SOURCE) throw Error("Suite too large");
  return program;
}

/** Read a bounded JSON response; never propagate provider diagnostics. */
async function readReply(response) {
  const size = Number(response.headers.get("content-length"));
  if (!response.ok || (Number.isFinite(size) && size > MAX_REPLY) || !response.body) {
    await response.body?.cancel().catch(() => {});
    throw Error("Invalid provider response");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let total = 0, body = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_REPLY) {
        await reader.cancel();
        throw Error("Provider reply too large");
      }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}

/** Require exactly one ordered, parseable result per required case. */
export function checkIsolatedOutput(stdout, problem, cases) {
  const records = stdout.split(/\r?\n/).filter(line => line.startsWith("__BYTEQUEST_CASE_"));
  if (records.length !== cases.length) return rejected("runtime_error");
  for (let i = 0; i < records.length; i++) {
    const prefix = "__BYTEQUEST_CASE_" + i + "__";
    if (!records[i].startsWith(prefix)) return rejected("runtime_error");
    try {
      const result = JSON.parse(records[i].slice(prefix.length));
      if (!result || result.ok !== true || !Object.hasOwn(result, "actual")) return rejected("runtime_error");
    } catch { return rejected("runtime_error"); }
  }
  const results = nativeResults(records.join("\n"), problem, cases);
  return results.every(r => r.passed) ? { accepted: true, status: "accepted" } : rejected("wrong_answer");
}

/**
 * Create a fail-closed, authenticated adapter for a dedicated deployment.
 * POST is never replayed automatically; only a known job token is polled.
 * Authentication, sandbox policy and network isolation must also be enforced
 * on the independently operated judge host.
 */
export function makeIsolatedJudge({
  url, apiKey, languageIds = {}, fetchImpl = fetch,
  now = Date.now, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  deadlineMs = 45000,
} = {}) {
  let base;
  try { base = new URL(url); } catch {}
  const ready = !!base && base.protocol === "https:" && !base.username && !base.password &&
    !base.search && !base.hash && !PUBLIC_HOSTS.has(base.hostname) &&
    typeof apiKey === "string" && apiKey.length >= 24 &&
    LANGUAGES.every(l => Number.isSafeInteger(languageIds[l]) && languageIds[l] > 0) &&
    new Set(LANGUAGES.map(l => languageIds[l])).size === LANGUAGES.length;
  const ids = { ...languageIds };
  return {
    ready,
    async run(source, problem, cases, language = "java") {
      if (!ready) return unavailable();
      let code;
      try { code = isolatedProgram(source, problem, cases, language); }
      catch { return unavailable(); }
      const deadline = now() + Math.min(45000, Math.max(1000, deadlineMs));
      const root = base.href.endsWith("/") ? base.href : base.href + "/";
      const headers = { "Content-Type": "application/json", "X-Auth-Token": apiKey, "X-Auth-User": apiKey };
      async function request(path, method, body) {
        const remaining = deadline - now();
        if (remaining <= 0) throw Error("Deadline");
        const response = await fetchImpl(new URL(path, root), {
          method, headers, redirect: "error", cache: "no-store",
          signal: AbortSignal.timeout(Math.max(1, Math.min(10000, remaining))),
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
        return await readReply(response);
      }
      try {
        const queued = await request("submissions?base64_encoded=true&wait=false", "POST", {
          source_code: encode(code), language_id: ids[language],
          enable_network: false, cpu_time_limit: 5, cpu_extra_time: 0,
          wall_time_limit: 12, memory_limit: 262144, stack_limit: 65536,
          max_processes_and_or_threads: 64, max_file_size: 256, number_of_runs: 1,
          enable_per_process_and_thread_time_limit: false,
          enable_per_process_and_thread_memory_limit: false,
        });
        const token = queued?.token;
        if (typeof token !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) return unavailable();
        const path = "submissions/" + token + "?base64_encoded=true&fields=token,status,stdout,time,memory";
        let result;
        for (let poll = 0; poll < 50 && now() < deadline; poll++) {
          if (poll) await sleep(Math.min(1000, Math.max(0, deadline - now())));
          if (now() >= deadline) break;
          try { result = await request(path, "GET"); }
          catch { result = null; continue; }
          if (result?.token !== token || !Number.isInteger(result.status?.id)) return unavailable();
          if (![1, 2].includes(result.status.id)) break;
        }
        if (!result || now() >= deadline) return unavailable();
        const status = result.status?.id;
        if (status === 5) return rejected("time_limit_exceeded");
        if (status === 6) return rejected("compile_error");
        if ([7, 8, 9, 10, 11, 12].includes(status)) return rejected("runtime_error");
        if (status !== 3) return unavailable();
        let verdict;
        try { verdict = checkIsolatedOutput(decode(result.stdout), problem, cases); }
        catch { return rejected("runtime_error"); }
        if (!verdict.accepted) return verdict;
        const seconds = Number(result.time), kib = Number(result.memory);
        if (result.time == null || result.memory == null || !Number.isFinite(seconds) ||
            seconds < 0 || seconds > 60 || !Number.isSafeInteger(kib) || kib <= 0 || kib > 262144) return unavailable();
        return {
          ...verdict, passed: cases.length, total: cases.length,
          runtimeMs: seconds * 1000, memoryBytes: kib * 1024,
          memoryMetric: "process_peak_rss", compiler: "isolated-" + language + "-" + ids[language],
          benchmarkVersion: "bq-isolated-v1", message: "All required tests passed in the isolated judge.",
        };
      } catch { return unavailable(); }
    },
  };
}
