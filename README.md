# zerovity-demo-setup

Zerovity Aisdlc Installation and Codebase Analysis – Setup Guide 

Step 1: Create the Parent Folder Structure 

Extract the downloaded Zerovity folder. 

Create one parent folder for your project. 

Inside the parent folder, keep your existing project and the Zerovity folder as siblings. 


Step 1: Install Zerovity in the Existing Project 

Open the terminal and execute the following command: 

node /Users/rameshp7/Desktop/Project/AI-Demo/Zerovity/demo-test/zerovity-aisdlcv2/zerovity-platform/bin/console.js

This command installs and configures Zerovity in your existing project. 

Note: Ensure the installer path matches the actual extracted folder location. 

Step 2: Open Claude Code / GitHub Copilot Terminal 

Open your existing project in VS Code. 

Open the integrated terminal. 

Select Claude Code or GitHub Copilot CLI. 

Ensure the terminal is running from your existing project root directory. 

Step 4: Execute Zerovity Commands 

Execute the following commands sequentially. 

Command 1: Onboard Codebase 

/zerovity:onboard-codebase 

Purpose: 

Analyse the existing project. 

Understand the codebase structure. 

Identify technologies and frameworks. 

Understand project configuration and dependencies. 

Command 2: Codebase Mapper 

/zerovity:codebase-mapper 

Purpose: 

Map the overall application architecture. 

Identify frontend and backend modules. 

Understand component and service relationships. 

Identify API integrations and dependencies. 

Generate a structured codebase map. 

Step 5: Expected Outcome 

After executing both commands, Zerovity will help establish an understanding of the existing project, its architecture, technologies and dependencies. 

Execution order: 

Create the parent folder and arrange both folders. 

Install Zerovity in the existing project. 

Open Claude Code / GitHub Copilot terminal. 

Execute /zerovity:onboard-codebase. 

Execute /zerovity:codebase-mapper. 

Review the generated reports and configuration files. 

Important: Always run onboard-codebase first, followed by codebase-mapper. 

 