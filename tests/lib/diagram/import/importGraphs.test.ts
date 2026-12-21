import { describe, expect, it } from "vitest";
import { ImportError, importDiagramText, isImportable } from "@/lib/diagram/import/importFile";
import { parseMermaidFlowchart } from "@/lib/diagram/import/importMermaidFlowchart";
import { parseTerraform } from "@/lib/diagram/import/importTerraform";
import { parseCsvGraph } from "@/lib/diagram/import/importCsv";
import { sectionFromGraph } from "@/lib/diagram/import/importGraph";
import { componentRows, connectionRows } from "@/lib/diagram/export/export";
import { createBlankDiagram } from "@/lib/diagram/factory";
import { absolutePosition } from "@/lib/diagram/layout/layout";
import type { DiagramNode, DiagramSection } from "@/lib/diagram/types";

const names = (section: DiagramSection) => new Map(section.nodes.map((node) => [node.id, node.data.label]));
const connections = (section: DiagramSection) => {
  const name = names(section);
  return (section.edges ?? []).map((edge) => `${name.get(edge.source)}>${name.get(edge.target)}${edge.label ? `:${edge.label}` : ""}`);
};
const node = (section: DiagramSection, label: string) => section.nodes.find((candidate) => candidate.data.label === label)!;
const overlaps = (nodes: DiagramNode[]) => {
  const boxes = nodes.filter((item) => item.type === "block").map((item) => ({ ...absolutePosition(item, nodes), ...item.size }));
  return boxes.some((a, i) => boxes.some((b, j) => j > i && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height));
};

describe("Mermaid flowcharts", () => {
  it("reads shapes, labels, chains, & groups, link kinds and subgraphs", () => {
    const flowchart = parseMermaidFlowchart(`---
title: Checkout
---
flowchart LR
  %% a comment
  start([Start]) --> cart[Cart] --> paid{"Paid?"}
  paid -->|Yes| ship[/Ship order/] & mail[[Send receipt]]
  paid -- No, retry --> cart
  subgraph back [Back office]
    ship -.-> db[(Orders DB)]
    mail ==> db
  end
  db <--> audit
  audit --- cart
  report <-- mail
  classDef hot fill:#f00
  class cart hot
`);
    expect(flowchart.title).toBe("Checkout");
    expect(flowchart.direction).toBe("LR");
    const shape = Object.fromEntries(flowchart.boxes.map((box) => [box.key, box.shape ?? (box.container ? "container" : "")]));
    expect(shape).toMatchObject({ start: "terminal", cart: "process", paid: "decision", ship: "data", mail: "subprocess", db: "database", audit: "process", back: "container" });
    expect(flowchart.boxes.find((box) => box.key === "paid")?.label).toBe("Paid?");
    expect(flowchart.boxes.find((box) => box.key === "ship")?.parent).toBe("back");
    const links = flowchart.links.map((link) => `${link.from}>${link.to}${link.label ? `:${link.label}` : ""}${link.dashed ? " dashed" : ""}${link.thick ? " thick" : ""}${link.direction && link.direction !== "forward" ? ` ${link.direction}` : ""}`);
    expect(links).toEqual([
      "start>cart",
      "cart>paid",
      "paid>ship:Yes",
      "paid>mail:Yes",
      "paid>cart:No, retry",
      "ship>db dashed",
      "mail>db thick",
      "db>audit both",
      "audit>cart none",
      "mail>report",
    ]);
    expect(flowchart.fixes.some((fix) => fix.includes("2 styling lines"))).toBe(true);
  });

  it("draws boxes and databases as architecture components when there are no flowchart steps", async () => {
    const result = await importDiagramText("graph TD\n  web[Website] -->|HTTPS| api(Orders API)\n  api --> db[(Postgres)]", "shop.mmd");
    const [section] = result.sections;
    expect(section.name).toBe("shop");
    expect(node(section, "Website").data).not.toHaveProperty("shape");
    expect(node(section, "Postgres").data).toMatchObject({ icon: "database" });
    expect(node(section, "Postgres").data).not.toHaveProperty("shape");
    expect(connections(section)).toEqual(["Website>Orders API:HTTPS", "Orders API>Postgres"]);
    // Top to bottom: each step below the one before.
    expect(node(section, "Orders API").position.y).toBeGreaterThan(node(section, "Website").position.y);
    expect(overlaps(section.nodes)).toBe(false);
  });

  it("still reads Mermaid sequence diagrams as sequence tabs, and refuses an empty flowchart", async () => {
    const sequence = await importDiagramText("sequenceDiagram\n  A->>B: Hi");
    expect(sequence.sections[0].kind).toBe("sequence");
    expect(() => parseMermaidFlowchart("flowchart LR\n  %% nothing\n")).toThrow(ImportError);
  });
});

const TERRAFORM = `
terraform { required_providers { aws = { source = "hashicorp/aws" } } }
variable "env" { default = "prod" }

resource "aws_vpc" "main" {
  cidr_block = "10.0.0.0/16"
  tags = { Name = "Main VPC" }
}
resource "aws_subnet" "private" {
  vpc_id = aws_vpc.main.id # in the VPC
}
resource "aws_security_group" "app" { vpc_id = aws_vpc.main.id }

resource "aws_lambda_function" "orders" {
  function_name = "orders-api"
  environment {
    variables = {
      QUEUE_URL = aws_sqs_queue.jobs.url
      TABLE     = "\${aws_dynamodb_table.orders.name}"
      NOTE      = "aws_s3_bucket.unused.id is only text"
    }
  }
  vpc_config {
    subnet_ids         = [aws_subnet.private.id]
    security_group_ids = [aws_security_group.app.id]
  }
}
resource "aws_sqs_queue" "jobs" { name = "jobs" }
resource "aws_dynamodb_table" "orders" { name = "orders" }
resource "aws_lambda_function" "worker" { function_name = "worker" }
resource "aws_lambda_event_source_mapping" "jobs" {
  event_source_arn = aws_sqs_queue.jobs.arn
  function_name    = aws_lambda_function.worker.arn
}
resource "aws_iam_role_policy" "orders" { role = aws_lambda_function.orders.role }
/* resource "aws_s3_bucket" "old" { } */
resource "aws_s3_bucket" "unused" {
  bucket = "unused"
}
module "auth" { source = "./auth" }
data "aws_caller_identity" "me" {}
resource "aws_api_gateway_rest_api" "public" {
  body = <<EOF
{ "x-target": "\${aws_lambda_function.orders.arn}", "auth": "\${module.auth.url}" }
EOF
}
`;

describe("Terraform", () => {
  it("draws resources and modules, connects references, puts networked ones in their VPC and leaves out glue", () => {
    const graph = parseTerraform(TERRAFORM);
    const box = (key: string) => graph.boxes.find((candidate) => candidate.key === key);
    expect(graph.boxes.map((candidate) => candidate.key).sort()).toEqual(
      ["aws_api_gateway_rest_api.public", "aws_dynamodb_table.orders", "aws_lambda_function.orders", "aws_lambda_function.worker", "aws_s3_bucket.unused", "aws_sqs_queue.jobs", "aws_vpc.main", "module.auth"].sort(),
    );
    expect(box("aws_vpc.main")?.container).toBe(true);
    expect(box("aws_lambda_function.orders")).toMatchObject({ label: "orders-api", technology: "AWS Lambda", icon: "function", parent: "aws_vpc.main", category: "AWS" });
    expect(box("aws_sqs_queue.jobs")?.parent).toBeUndefined();
    expect(box("module.auth")?.technology).toBe("Terraform module");
    const links = graph.links.map((link) => `${link.from}>${link.to}`);
    expect(links).toEqual(
      expect.arrayContaining([
        "aws_lambda_function.orders>aws_sqs_queue.jobs",
        "aws_lambda_function.orders>aws_dynamodb_table.orders",
        "aws_sqs_queue.jobs>aws_lambda_function.worker",
        "aws_api_gateway_rest_api.public>aws_lambda_function.orders",
        "aws_api_gateway_rest_api.public>module.auth",
      ]),
    );
    // Text that only looks like a reference, and glue to a component, aren't connections.
    expect(links.some((link) => link.includes("aws_s3_bucket.unused"))).toBe(false);
    expect(links).toHaveLength(5);
    expect(graph.fixes[0]).toMatch(/Left out 4 resources/);
    expect(graph.fixes[1]).toMatch(/1 data source/);
  });

  it("imports .tf files as a tidy tab, and refuses Terraform with nothing to draw", async () => {
    expect(isImportable("main.tf")).toBe(true);
    const result = await importDiagramText(TERRAFORM, "main.tf");
    const [section] = result.sections;
    expect(section.name).toBe("main");
    const lambda = node(section, "orders-api");
    expect(section.nodes.find((candidate) => candidate.id === lambda.parentId)?.data.label).toBe("main");
    expect(result.legend.map((entry) => entry.label)).toEqual(["AWS", "Terraform modules"]);
    expect(overlaps(section.nodes)).toBe(false);
    expect(() => parseTerraform('resource "aws_iam_role" "x" { name = "x" }')).toThrow(/only configures/);
    expect(() => parseTerraform('variable "x" {}')).toThrow(ImportError);
  });
});

describe("CSV lists", () => {
  it("brings the component and connection lists Building Block exports back as they went out", async () => {
    const diagram = createBlankDiagram("Shop");
    const web: DiagramNode = { id: "w", type: "block", position: { x: 0, y: 0 }, size: { width: 140, height: 56 }, parentId: "front", data: { kind: "block", label: "Web", containerId: "front", owner: "Team A", colorKey: diagram.legend[0].key, fields: { Cost: "40" } } };
    const api: DiagramNode = { id: "a", type: "block", position: { x: 300, y: 0 }, size: { width: 140, height: 56 }, data: { kind: "block", label: "API", containerId: null, technology: "Java" } };
    const front: DiagramNode = { id: "front", type: "container", position: { x: 0, y: 0 }, size: { width: 300, height: 200 }, data: { kind: "container", label: "Front end" } };
    diagram.fields = ["Cost"];
    diagram.sections[0] = { ...diagram.sections[0], name: "Overview", nodes: [front, web, api], edges: [{ id: "e", source: "w", target: "a", label: "Orders", protocol: "REST", style: "dashed", direction: "both" }] };
    const csv = (rows: string[][]) => rows.map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(",")).join("\n");

    const components = await importDiagramText(csv(componentRows(diagram)), "components.csv", diagram.legend);
    const [tab] = components.sections;
    expect(tab.name).toBe("Overview");
    expect(components.fields).toEqual(["Cost"]);
    expect(node(tab, "Web").data).toMatchObject({ owner: "Team A", colorKey: diagram.legend[0].key, fields: { Cost: "40" } });
    expect(node(tab, "API").data).toMatchObject({ technology: "Java" });
    expect(tab.nodes.find((candidate) => candidate.id === node(tab, "Web").parentId)?.data.label).toBe("Front end");
    expect(components.legend).toEqual([]);

    const links = await importDiagramText(csv(connectionRows(diagram)), "connections.csv");
    expect(connections(links.sections[0])).toEqual(["Web>API:Orders"]);
    expect(links.sections[0].edges?.[0]).toMatchObject({ protocol: "REST", style: "dashed", direction: "both" });
  });

  it("reads a team's own list with a Section column into tabs, and says what it needs", () => {
    const graph = parseCsvGraph("Name;Tab;Group;Category;Version;Part of\nOrders;Shop;Core;Services;2.1;\nStock;Shop;Core;Services;;\nPayments;Finance;;External;;\nHandler;Shop;;;;Orders\n", "List");
    expect(graph.tabs.map((tab) => tab.name)).toEqual(["Shop", "Finance"]);
    expect(graph.fields).toEqual(["Version"]);
    expect(graph.tabs[0].boxes.find((box) => box.key === "core")).toMatchObject({ container: true, label: "Core" });
    expect(graph.tabs[0].boxes.find((box) => box.key === "orders")).toMatchObject({ parent: "core", category: "Services", fields: { Version: "2.1" } });
    expect(graph.fixes.some((fix) => fix.includes("1 row from internal designs"))).toBe(true);
    expect(() => parseCsvGraph("Colour,Size\nred,2\n", "x")).toThrow(/Name column/);
  });
});

describe("drawing boxes and links", () => {
  it("drops links that repeat or don't join two components, cuts parent loops, and reuses legend categories by name", () => {
    const legend = [{ key: "svc", label: "Services", color: "#8fd19e" }];
    const { section, newLegend, skipped } = sectionFromGraph(
      "T",
      [
        { key: "g", label: "Group", container: true, parent: "h" },
        { key: "h", label: "Other", container: true, parent: "g" },
        { key: "a", label: "A", parent: "g", category: "services" },
        { key: "b", label: "B", category: "Queues" },
      ],
      [{ from: "a", to: "b" }, { from: "a", to: "b" }, { from: "a", to: "g" }, { from: "a", to: "zz" }, { from: "b", to: "b" }],
      { legend },
    );
    expect(skipped).toBe(4);
    expect(section.edges).toHaveLength(1);
    expect(node(section, "A").data.colorKey).toBe("svc");
    expect(newLegend.map((entry) => entry.label)).toEqual(["Queues"]);
    expect(newLegend[0].color).not.toBe("#8fd19e");
    const group = node(section, "Group");
    const other = node(section, "Other");
    expect(!!group.parentId && !!other.parentId).toBe(false);
  });
});
