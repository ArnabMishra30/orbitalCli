import dotenv from "dotenv";
dotenv.config(); // ✅ FIRST

console.log("CLI DATABASE_URL:", process.env.DATABASE_URL);

import prisma from "../../../lib/db.js";
import { cancel, confirm, intro, isCancel, outro } from "@clack/prompts";
import { logger } from "better-auth";
import { createAuthClient } from "better-auth/client";
import { deviceAuthorizationClient } from "better-auth/client/plugins";
import chalk from "chalk";
import { Command } from "commander";
import fs from "fs/promises";
import open from "open";
import os from "os";
import path from "path";
import yoctoSpinner from "yocto-spinner";
import * as z from "zod/v4";
// import dotenv from "dotenv";
import { clearStoredToken, getStoredToken, isTokenExpired, requireAuth, storeToken } from "../../../lib/token.js";

// dotenv.config();

const DEMO_URL = "http://localhost:3005";
const CLIENT_ID = process.env.GITHUB_CLIENT_ID;
export const CONFIG_DIR = path.join(os.homedir(), ".better-auth");
export const TOKEN_FILE = path.join(CONFIG_DIR, "token.json");


// ============================================
// TOKEN MANAGEMENT (Export these for use in other commands)
// CAN WRITE HERE IF NEEDED
// ============================================



// ============================================
// LOGIN COMMAND
// ============================================

export async function loginAction(opts) {
    const options = z
        .object({
            serverUrl: z.string().optional(),
            clientId: z.string().optional(),
        })

    const serverUrl = options.serverUrl || DEMO_URL;
    const clientId = options.clientId || CLIENT_ID;

    intro(chalk.bold("🔐 Better Auth CLI Login"));

    //TODO: CHANGE THIS TOKEN MANAGEMENT UTILS
    const existingToken = await getStoredToken();
    const expired = await isTokenExpired();

    if (existingToken && !expired) {
        const shouldReauth = await confirm({
            message: "You're already logged in. Do you want to log in again?",
            initialValue: false,
        });

        if (isCancel(shouldReauth) || !shouldReauth) {
            cancel("Login cancelled");
            process.exit(0);
        }
    }

    // Create the auth client
    const authClient = createAuthClient({
        baseURL: serverUrl,
        plugins: [deviceAuthorizationClient()],
    });

    const spinner = yoctoSpinner({ text: "Requesting device authorization..." });
    spinner.start();

    try {
        // Request device code
        const { data, error } = await authClient.device.code({
            client_id: clientId,
            scope: "openid profile email",
        });
        spinner.stop();

        if (error || !data) {
            logger.error(
                `Failed to request device authorization: ${error?.error_description || error?.message || "Unknown error"}`
            );
            process.exit(1);
        }

        const {
            device_code,
            user_code,
            verification_uri,
            verification_uri_complete,
            interval = 5,
            expires_in,
        } = data;

        console.log(chalk.cyan("📱 Device Authorization Required"));
        console.log(
            `Please visit: ${chalk.underline.blue(
                verification_uri_complete || verification_uri
            )}`
        );
        console.log(`Enter code: ${chalk.bold.green(user_code)}`);

        // Ask if user wants to open browser
        const shouldOpen = await confirm({
            message: "Open browser automatically?",
            initialValue: true,
        });

        if (!isCancel(shouldOpen) && shouldOpen) {
            const urlToOpen = verification_uri_complete || verification_uri;
            await open(urlToOpen);
        }

        // Start polling
        console.log(
            chalk.gray(
                `Waiting for authorization (expires in ${Math.floor(
                    expires_in / 60
                )} minutes)...`
            )
        );

        const token = await pollForToken(
            authClient,
            device_code,
            clientId,
            interval
        );

        if (token) {
            // Store the token
            const saved = await storeToken(token);

            if (!saved) {
                console.log(
                    chalk.yellow("\n⚠️  Warning: Could not save authentication token.")
                );
                console.log(
                    chalk.yellow("You may need to login again on next use.")
                );
            }

            //TODO:: GET THE USER DATA

            outro(
                chalk.green(
                    "✅ Login successful! "
                )
            );
            console.log(chalk.gray(`\n📁 Token saved to: ${TOKEN_FILE}`));
            console.log(
                chalk.gray("   You can now use AI commands without logging in again.\n")
            );
        }

    } catch (err) {
        spinner.stop();
        console.error(chalk.red("\nLogin failed:"), err.message);
        process.exit(1);
    }
}

async function pollForToken(authClient, deviceCode, clientId, initialInterval) {
    let pollingInterval = initialInterval;
    const spinner = yoctoSpinner({ text: "", color: "cyan" });
    let dots = 0;

    return new Promise((resolve, reject) => {
        const poll = async () => {
            dots = (dots + 1) % 4;
            spinner.text = chalk.gray(
                `Polling for authorization${".".repeat(dots)}${" ".repeat(3 - dots)}`
            );
            if (!spinner.isSpinning) spinner.start();

            try {
                const { data, error } = await authClient.device.token({
                    grant_type: "urn:ietf:params:oauth:grant-type:device_code",
                    device_code: deviceCode,
                    client_id: clientId,
                    fetchOptions: {
                        headers: {
                            "user-agent": `Better Auth CLI`,
                        },
                    },
                });

                if (data?.access_token) {
                    console.log(
                        chalk.bold.yellow(`Your access token: ${data.access_token}`)
                    );
                    spinner.stop();
                    resolve(data);
                    return;
                } else if (error) {
                    switch (error.error) {
                        case "authorization_pending":
                            // Continue polling
                            break;
                        case "slow_down":
                            pollingInterval += 5;
                            break;
                        case "access_denied":
                            spinner.stop();
                            logger.error("Access was denied by the user");
                            process.exit(1);
                            break;
                        case "expired_token":
                            spinner.stop();
                            logger.error("The device code has expired. Please try again.");
                            process.exit(1);
                            break;
                        default:
                            spinner.stop();
                            logger.error(`Error: ${error.error_description}`);
                            process.exit(1);
                    }
                }
            } catch (err) {
                spinner.stop();
                logger.error(`Network error: ${err.message}`);
                process.exit(1);
            }
            setTimeout(poll, pollingInterval * 1000);
        }
        setTimeout(poll, pollingInterval * 1000);
    })
}

// ============================================
// LOGOUT ACTION
// ============================================

export async function logoutAction() {
    intro(chalk.bold("👋 Logout"));

    const token = await getStoredToken();

    if (!token) {
        console.log(chalk.yellow("You're not logged in."));
        process.exit(0);
    }

    const shouldLogout = await confirm({
        message: "Are you sure you want to logout?",
        initialValue: false,
    });

    if (isCancel(shouldLogout) || !shouldLogout) {
        cancel("Logout cancelled");
        process.exit(0);
    }

    const cleared = await clearStoredToken();

    if (cleared) {
        outro(chalk.green("✅ Successfully logged out!"));
    } else {
        console.log(chalk.yellow("⚠️  Could not clear token file."));
    }
}

// ============================================
// WHOAMI COMMAND
// ============================================

export async function whoamiAction(opts) {
    const token = await requireAuth();
    if (!token?.access_token) {
        console.log("No access token found. Please login.");
        process.exit(1);
    }

    const user = await prisma.user.findFirst({
        where: {
            sessions: {
                some: {
                    token: token.access_token,
                },
            },
        },
        select: {
            id: true,
            name: true,
            email: true,
            image: true,
        },
    });

    // Output user session info
    console.log(
        chalk.bold.greenBright(`\n👤 User: ${user.name}
📧 Email: ${user.email}
👤 ID: ${user.id}`)
    );
}

// async function withRetry(fn, retries = 3) {
//     try {
//         return await fn();
//     } catch (err) {
//         if (retries <= 0) throw err;

//         // Neon cold-start / connection refused
//         if (err && err.code === "ECONNREFUSED") {
//             await new Promise((r) => setTimeout(r, 1000));
//             return withRetry(fn, retries - 1);
//         }

//         throw err;
//     }
// }


// export async function whoamiAction(opts) {
//     const token = await requireAuth();

//     if (!token || !token.access_token) {
//         console.log(chalk.red("❌ Not logged in. Please login first."));
//         process.exit(1);
//     }
//     let user;
//     try {
//         user = await withRetry(() =>
//             prisma.user.findFirst({
//                 where: {
//                     sessions: {
//                         some: {
//                             token: token.access_token,
//                         },
//                     },
//                 },
//                 select: {
//                     id: true,
//                     name: true,
//                     email: true,
//                     image: true,
//                 },
//             })
//         );
//     } catch (err) {
//         console.log(
//             chalk.red("❌ Unable to connect to database. Please try again.")
//         );
//         process.exit(1);
//     }

//     if (!user) {
//         console.log(
//             chalk.yellow("⚠️ Session expired or invalid. Please login again.")
//         );
//         process.exit(1);
//     }

//     console.log(
//         chalk.bold.greenBright(`
// 👤 User: ${user.name || "N/A"}
// 📧 Email: ${user.email || "N/A"}
// 🆔 ID: ${user.id}
// `)
//     );
// }


// ============================================
// COMMANDER SETUP
// ============================================

export const login = new Command("login")
    .description("Login to Better Auth")
    .option("--server-url <url>", "The Better Auth server URL", DEMO_URL)
    .option("--client-id <id>", "The OAuth client ID", CLIENT_ID)
    .action(loginAction);

export const logout = new Command("logout")
    .description("Logout and clear stored credentials")
    .action(logoutAction);

export const whoami = new Command("whoami")
    .description("Show current authenticated user")
    .option("--server-url <url>", "The Better Auth server URL", DEMO_URL)
    .action(whoamiAction);