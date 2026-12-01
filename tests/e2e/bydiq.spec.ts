import { expect, test } from "@playwright/test";

test.describe("BYDIQ Three-App Suite", () => {
  test("Public website renders bank-auction-only positioning and BYDIQ brand", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("brand-logo")).toContainText("BYDIQ");
    await expect(page.getByTestId("home-hero-title")).toBeVisible();
    await page.goto("/explore");
    await expect(page.getByTestId("results-count")).toBeVisible();
    await expect(page.locator("body")).not.toContainText("AuctionIQ");
  });

  test("Customer login, dashboard tabs, and community forum", async ({ page }) => {
    await page.goto("/login");
    await page.getByTestId("login-email").fill("customer@bydiq.com");
    await page.getByTestId("login-password").fill("Customer@123");
    await page.getByTestId("login-submit").click();
    await expect(page).toHaveURL(/\/dashboard/);
    await page.getByTestId("dash-tab-community").click();
    await expect(page.getByPlaceholder("Search community discussions…")).toBeVisible();
  });

  test("Director logs into independent Employee OS (/console)", async ({ page }) => {
    await page.goto("/login");
    await page.getByTestId("login-email").fill("garvit@bydiq.com");
    await page.getByTestId("login-password").fill("Director@123");
    await page.getByTestId("login-submit").click();
    await expect(page).toHaveURL(/\/console/);
    await expect(page.getByText("Employee OS")).toBeVisible();
  });

  test("Forgot password & reset password validation UI", async ({ page }) => {
    await page.goto("/login");
    await page.getByTestId("forgot-password-link").click();
    await expect(page).toHaveURL(/\/forgot-password/);
    await page.getByTestId("forgot-email").fill("unknown@example.com");
    await page.getByTestId("forgot-submit").click();
    await expect(page.getByTestId("forgot-success")).toBeVisible();

    await page.goto("/reset-password");
    await expect(page.getByTestId("reset-missing-token")).toBeVisible();

    await page.goto("/reset-password?token=sample-token");
    await page.getByTestId("reset-password").fill("StrongPass@1");
    await page.getByTestId("reset-confirm").fill("MismatchPass@2");
    await page.getByTestId("reset-submit").click();
    await expect(page.getByText("Passwords do not match.")).toBeVisible();
  });
});
