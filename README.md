# Zerovity AI-SDLC Demo Setup

This guide describes how to install and configure Zerovity for an existing project and then generate codebase analysis reports.

## Prerequisites

- Node.js
- VS Code
- GitHub Copilot CLI or Claude Code
- A Zerovity package folder at the location shown below

## Folder Structure

Place the existing project and the extracted Zerovity folder beside each other:

```text
project-root/
├── existing-project/
└── zerovity-aisdlcv2/
```

Run the commands from the existing project's root directory unless stated otherwise.

## Installation

1. Extract the Zerovity package.
2. Create a parent folder containing both the existing project and Zerovity folders.
3. Open the existing project in VS Code.
4. Open the integrated terminal.

Install Zerovity by running:

```bash
node /Users/rameshp7/Desktop/Project/AI-Demo/Zerovity/demo-test/zerovity-aisdlcv2/zerovity-platform/bin/console.js
```

> Update the installer path if Zerovity is located somewhere else.

## Run Zerovity Commands

Open the Claude Code or GitHub Copilot terminal in the existing project root, then run the commands in the following order.

### 1. Onboard the Codebase

```text
/zerovity:onboard-codebase
```

This command:

- Analyzes the existing project
- Identifies technologies and frameworks
- Understands the project structure
- Reviews project configuration and dependencies

### 2. Map the Codebase

```text
/zerovity:codebase-mapper
```

This command:

- Maps the overall application architecture
- Identifies frontend and backend modules
- Understands component and service relationships
- Identifies API integrations and dependencies
- Generates a structured codebase map

## Execution Sequence

1. Create the parent folder and sibling folder structure.
2. Install Zerovity in the existing project.
3. Open the Claude Code or GitHub Copilot terminal.
4. Run `/zerovity:onboard-codebase`.
5. Run `/zerovity:codebase-mapper`.
6. Review the generated reports and configuration files.

> Run the onboard command first, followed by the codebase mapper. The analysis workflow depends on this order.
