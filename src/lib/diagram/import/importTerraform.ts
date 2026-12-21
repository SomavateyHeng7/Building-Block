import type { ComponentIconKey } from "../features/componentIcons";
import type { BlockShape } from "../types";
import type { GraphBox, GraphLink } from "./importGraph";
import { ImportError } from "./importMermaid";

/**
 * Terraform (`.tf`) read as an architecture picture: each resource and module is a component, a resource that refers
 * to another (`aws_sqs_queue.orders.arn`) is connected to it, and networks (VPCs, virtual networks) are containers
 * holding what's placed in them. Glue that isn't a part of the system (IAM, policies, attachments, rules, routes) is
 * left out, but a piece of glue joining two components (an event source mapping, a subscription) becomes a
 * connection between them. Nothing is run and no provider is contacted: it's the text alone.
 */
export interface TerraformGraph {
  boxes: GraphBox[];
  links: GraphLink[];
  fixes: string[];
}

interface Block {
  kind: "resource" | "module" | "data";
  type: string;
  name: string;
  body: string;
}

/** Whether text looks like Terraform. */
export function isTerraform(text: string, fileName = ""): boolean {
  if (/\.tf$/i.test(fileName)) return true;
  return /^\s*(resource|module)\s+"[\w-]+"(\s+"[\w-]+")?\s*\{/m.test(text) && !/^\s*</.test(text);
}

/** Comments, strings and heredocs blanked out (same length, so positions hold), for finding braces and references. */
function code(text: string): string {
  let out = "";
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    const next = text[index + 1];
    if (char === "#" || (char === "/" && next === "/")) {
      const end = text.indexOf("\n", index);
      const stop = end < 0 ? text.length : end;
      out += " ".repeat(stop - index);
      index = stop;
    } else if (char === "/" && next === "*") {
      const end = text.indexOf("*/", index + 2);
      const stop = end < 0 ? text.length : end + 2;
      out += text.slice(index, stop).replace(/[^\n]/g, " ");
      index = stop;
    } else if (char === "<" && next === "<" && /^<<-?([A-Z_]+)\n/i.test(text.slice(index, index + 64))) {
      const [opener, word] = /^<<-?([A-Z_]+)\n/i.exec(text.slice(index))!;
      const close = new RegExp(`\\n\\s*${word}\\s*(\\n|$)`).exec(text.slice(index + opener.length));
      const stop = close ? index + opener.length + close.index + close[0].length : text.length;
      // Interpolations in a heredoc still refer to things: keep `${…}`, blank the rest.
      out += text.slice(index, stop).replace(/\$\{[^}]*\}|[^\n]/g, (piece) => (piece.length > 1 ? piece : " "));
      index = stop;
    } else if (char === '"') {
      let stop = index + 1;
      let interpolation = "";
      while (stop < text.length && text[stop] !== '"' && text[stop] !== "\n") {
        if (text[stop] === "\\") stop++;
        else if (text[stop] === "$" && text[stop + 1] === "{") {
          const end = text.indexOf("}", stop);
          if (end > 0) {
            interpolation += ` ${text.slice(stop + 2, end)} `;
            stop = end;
          }
        }
        stop++;
      }
      const length = stop + 1 - index;
      // A string's quotes and text become spaces, but what it interpolates is kept, so references in it count.
      out += `"${interpolation.slice(0, Math.max(0, length - 2)).padEnd(Math.max(0, length - 2))}"`.slice(0, length);
      index = stop + 1;
    } else {
      out += char;
      index++;
    }
  }
  return out;
}

/** The top-level `resource`, `module` and `data` blocks. */
function blocks(text: string): Block[] {
  const plain = code(text);
  const found: Block[] = [];
  const opener = /^[ \t]*(resource|module|data)\s+"([\w-]+)"(?:\s+"([\w-]+)")?\s*\{/gm;
  // Only at the top level: braces are counted from where the last block ended.
  let after = 0;
  for (let match = opener.exec(text); match; match = opener.exec(text)) {
    if (match.index < after) continue;
    // A line commented out reads as spaces in `plain`.
    if (!plain.slice(match.index, match.index + match[0].length).trim()) continue;
    let depth = 0;
    let end = -1;
    for (let index = match.index + match[0].length - 1; index < plain.length; index++) {
      if (plain[index] === "{") depth++;
      else if (plain[index] === "}" && --depth === 0) {
        end = index;
        break;
      }
    }
    if (end < 0) break;
    const kind = match[1] as Block["kind"];
    const type = kind === "module" ? "module" : match[2];
    const name = kind === "module" ? match[2] : (match[3] ?? "");
    if (name) found.push({ kind, type, name, body: text.slice(match.index + match[0].length, end) });
    after = end + 1;
    opener.lastIndex = after;
  }
  return found;
}

/** Resource types that configure others rather than being part of the system. */
const GLUE = [
  /_iam_/, /_policy/, /_attachment$/, /_association$/, /_rule$/, /_route($|_table)/, /_permission$/, /_role$/,
  /_security_group$/, /_network_security_group$/, /_firewall/, /_subnet$/, /_subnetwork$/, /_record$/, /_version$/,
  /_alias$/, /_mapping$/, /_subscription$/, /_trigger$/, /_binding$/, /_member$/, /_secret_version$/,
  /_target$/, /_listener/, /_target_group/, /_log_group$/, /_metric_alarm$/, /_key_pair$/,
  /^random_/, /^null_resource$/, /^terraform_data$/, /^time_/, /^tls_/, /^local_/,
  /_resource_group$/, /_project_service$/, /_service_account_key$/, /_parameter$/, /_lifecycle/, /_notification$/,
  /_access_block$/, /_ownership_controls$/, /_versioning$/, /_server_side_encryption/, /_cors_configuration$/,
];
/** Networks hold the components placed in them. */
const NETWORK = /^(aws_vpc|google_compute_network|azurerm_virtual_network)$/;
const SUBNET = /^(aws_subnet|google_compute_subnetwork|azurerm_subnet)$/;

const PROVIDERS: Record<string, string> = { aws: "AWS", google: "Google Cloud", azurerm: "Azure", kubernetes: "Kubernetes", helm: "Helm", cloudflare: "Cloudflare", datadog: "Datadog" };

/** Friendly names for common services; anything else is the type in words ("aws_sns_topic" → "AWS SNS topic"). */
const SERVICES: [RegExp, string, ComponentIconKey?, BlockShape?][] = [
  [/^aws_lambda_function$/, "AWS Lambda", "function"],
  [/^aws_(db_instance|rds_cluster)$/, "Amazon RDS", "database"],
  [/^aws_dynamodb_table$/, "Amazon DynamoDB", "database"],
  [/^aws_s3_bucket$/, "Amazon S3", "storage"],
  [/^aws_sqs_queue$/, "Amazon SQS", "queue"],
  [/^aws_sns_topic$/, "Amazon SNS", "event"],
  [/^aws_(kinesis_stream|msk_cluster)$/, "Amazon Kinesis / MSK", "event"],
  [/^aws_elasticache_/, "Amazon ElastiCache", "cache"],
  [/^aws_(api_gateway_rest_api|apigatewayv2_api)$/, "Amazon API Gateway", "api"],
  [/^aws_(lb|alb|elb)$/, "Elastic Load Balancing", "api"],
  [/^aws_cloudfront_distribution$/, "Amazon CloudFront", "web"],
  [/^aws_(ecs_service|ecs_cluster)$/, "Amazon ECS", "service"],
  [/^aws_eks_cluster$/, "Amazon EKS", "service"],
  [/^aws_instance$/, "Amazon EC2", "service"],
  [/^aws_cognito_user_pool$/, "Amazon Cognito", "identity"],
  [/^aws_(sfn_state_machine)$/, "AWS Step Functions", "scheduler"],
  [/^aws_cloudwatch_event_rule$/, "Amazon EventBridge", "scheduler"],
  [/^google_cloudfunctions2?_function$/, "Cloud Functions", "function"],
  [/^google_cloud_run(_v2)?_service$/, "Cloud Run", "service"],
  [/^google_sql_database_instance$/, "Cloud SQL", "database"],
  [/^google_storage_bucket$/, "Cloud Storage", "storage"],
  [/^google_pubsub_topic$/, "Pub/Sub", "event"],
  [/^google_container_cluster$/, "GKE", "service"],
  [/^google_bigquery_dataset$/, "BigQuery", "analytics"],
  [/^google_redis_instance$/, "Memorystore", "cache"],
  [/^azurerm_(linux_|windows_)?function_app$/, "Azure Functions", "function"],
  [/^azurerm_(linux_|windows_)?web_app$|^azurerm_app_service$/, "Azure App Service", "web"],
  [/^azurerm_(mssql|postgresql|mysql)(_flexible)?_(server|database)$/, "Azure SQL / Database", "database"],
  [/^azurerm_cosmosdb_account$/, "Azure Cosmos DB", "database"],
  [/^azurerm_storage_account$/, "Azure Storage", "storage"],
  [/^azurerm_servicebus_(namespace|queue|topic)$/, "Azure Service Bus", "queue"],
  [/^azurerm_eventhub(_namespace)?$/, "Azure Event Hubs", "event"],
  [/^azurerm_kubernetes_cluster$/, "AKS", "service"],
  [/^azurerm_redis_cache$/, "Azure Cache for Redis", "cache"],
  [/^azurerm_api_management$/, "Azure API Management", "api"],
  [/^kubernetes_(deployment|stateful_set)(_v1)?$/, "Kubernetes", "service"],
];

function technologyOf(type: string): { technology: string; icon?: ComponentIconKey } {
  for (const [pattern, name, icon] of SERVICES) if (pattern.test(type)) return { technology: name, icon };
  if (type === "module") return { technology: "Terraform module" };
  const [provider, ...rest] = type.split("_");
  const service = rest.join(" ");
  const upper = rest[0] && rest[0].length <= 4 ? `${rest[0].toUpperCase()} ${rest.slice(1).join(" ")}` : service;
  return { technology: `${PROVIDERS[provider] ?? provider} ${upper}`.trim() };
}

/** `name = "orders-api"` at the block's own level, when it's plain text. */
function ownName(body: string): string | undefined {
  let depth = 0;
  for (const line of body.split("\n")) {
    if (depth === 0) {
      const name = /^\s*(name|function_name|bucket|cluster_identifier|identifier|cluster_name|queue_name|topic_name|table_name)\s*=\s*"([^"$]+)"\s*$/.exec(line);
      if (name) return name[2];
    }
    depth += (line.match(/\{/g)?.length ?? 0) - (line.match(/\}/g)?.length ?? 0);
  }
  return undefined;
}

const MAX_TERRAFORM_BLOCKS = 2000;

export function parseTerraform(text: string): TerraformGraph {
  const all = blocks(text).slice(0, MAX_TERRAFORM_BLOCKS);
  const resources = all.filter((block) => block.kind !== "data");
  if (!resources.length) throw new ImportError("There are no resources or modules in that Terraform to draw.");
  const address = (block: Block) => (block.kind === "module" ? `module.${block.name}` : `${block.type}.${block.name}`);
  const byAddress = new Map(resources.map((block) => [address(block), block]));
  const isGlue = (block: Block) => block.kind === "resource" && !NETWORK.test(block.type) && GLUE.some((pattern) => pattern.test(block.type));

  // What each block refers to: `type.name` and `module.name` in its code (strings' interpolations included).
  const refs = new Map<string, string[]>();
  for (const block of resources) {
    const plain = code(block.body);
    const found = new Set<string>();
    for (const match of plain.matchAll(/\b(module\.[\w-]+|[a-z][a-z0-9]*_[a-z0-9_]+\.[\w-]+)/g)) {
      const target = match[1];
      if (target !== address(block) && byAddress.has(target)) found.add(target);
    }
    refs.set(address(block), [...found]);
  }

  // Networks: a component goes in the network it refers to, directly or through a subnet or security group.
  const networkOf = (start: string): string | undefined => {
    const seen = new Set<string>();
    const queue = [start];
    while (queue.length) {
      const at = queue.shift()!;
      for (const target of refs.get(at) ?? []) {
        if (seen.has(target)) continue;
        seen.add(target);
        const block = byAddress.get(target)!;
        if (NETWORK.test(block.type)) return target;
        if (SUBNET.test(block.type) || /security_group$/.test(block.type)) queue.push(target);
      }
    }
    return undefined;
  };

  const boxes: GraphBox[] = [];
  const links: GraphLink[] = [];
  let glue = 0;
  for (const block of resources) {
    const key = address(block);
    if (NETWORK.test(block.type)) {
      boxes.push({ key, label: ownName(block.body) ?? block.name, container: true, description: `${block.type}.${block.name}` });
      continue;
    }
    if (isGlue(block)) {
      glue++;
      // Glue joining two or more components: draw them as connected (the first it names to the others).
      const ends = (refs.get(key) ?? []).filter((target) => {
        const other = byAddress.get(target)!;
        return !isGlue(other) && !NETWORK.test(other.type);
      });
      for (const to of ends.slice(1)) links.push({ from: ends[0], to, description: `Through ${key}` });
      continue;
    }
    const { technology, icon } = technologyOf(block.type);
    boxes.push({
      key,
      label: ownName(block.body) ?? block.name.replace(/[_-]+/g, " "),
      technology,
      ...(icon ? { icon } : {}),
      category: technology.split(" ")[0] === "Terraform" ? "Terraform modules" : PROVIDERS[block.type.split("_")[0]] ?? undefined,
      parent: networkOf(key),
      description: block.kind === "module" ? `module.${block.name}` : `${block.type}.${block.name}`,
    });
    for (const target of refs.get(key) ?? []) {
      const other = byAddress.get(target)!;
      if (!isGlue(other) && !NETWORK.test(other.type)) links.push({ from: key, to: target });
    }
  }
  if (!boxes.some((box) => !box.container)) throw new ImportError("That Terraform only configures things (IAM, policies, routes): there are no components to draw.");

  const fixes: string[] = [];
  const data = all.length - resources.length;
  if (glue) fixes.push(`Left out ${glue} resource${glue === 1 ? "" : "s"} that configure others (IAM, policies, attachments, rules, routes, subnets); where one joins two components, they're connected.`);
  if (data) fixes.push(`Left out ${data} data source${data === 1 ? "" : "s"}: they read what's already there.`);
  fixes.push("Connections point from a resource to what it refers to; check their direction, and add what flows and the protocol.");
  return { boxes, links, fixes };
}
