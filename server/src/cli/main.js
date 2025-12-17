#!/usr/bin/env node
import dotenv from 'dotenv'
import chalk from 'chalk'
import figlet from 'figlet'
import { Command } from "commander";
import { login, logout, whoami } from './commands/auth/login.js';
import { wakeUp } from './commands/ai/wakeUp.js';

dotenv.config();

async function main() {
    //Display Banner
    console.log(
        chalk.cyan(
            figlet.textSync("Orbital CLI", {
                font: "Standard",
                horizontalLayout: "default"
            })
        )
    )

    console.log(
        chalk.gray("A CLI based AI Tool \n")
    )

    const program = new Command("orbital");

    program
        .version("0.0.1")
        .description("Orbit CLI - A CLI Based AI Tool")
        .addCommand(login)
        .addCommand(logout)
        .addCommand(whoami)
        .addCommand(wakeUp)

    // Default action shows help
    program.action(() => {
        program.help();
    });

    program.parse();
}

main().catch((error) => {
    console.error(chalk.red("Error running Orbit CLI:"), error);
    process.exit(1);
});