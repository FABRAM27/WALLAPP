# Wallapp browser edition

Wallapp is a personal ledger for one Windows laptop. It keeps financial records in your browser’s IndexedDB database and calculates everything locally. Browser preview **0.1.0** uses COP and starts in the America/Bogota time zone.

## Open the app

1. Download [Wallapp-Windows.zip](https://github.com/FABRAM27/WALLAPP/raw/refs/heads/main/downloads/Wallapp-Windows.zip) or copy the ZIP by USB.
2. In File Explorer, right-click the ZIP, choose **Extract All**, and open the extracted folder.
3. Double-click **Start Wallapp.exe**. The launcher opens the local address in your default browser. To use another browser, open **http://127.0.0.1:48721/** in a regular Edge or Chrome profile while the launcher is running. Always use the same browser and profile for the same ledger. This preview executable is unsigned and Windows may show an unrecognized-publisher message.
4. Select **Add first account** and enter your account or cash wallet name, opening date, and starting balance. Zero is valid. Use **Add movement** for spending or income. Amounts use Colombian formatting, for example **19.000,50** or **19000**.
5. Close the tab when finished. To stop the local launcher, right-click **Wallapp local launcher** in the Windows notification area and select **Exit Wallapp launcher**. Reopen the same way next time.

The extracted package contains the interface and launcher. It needs no installer, account, terminal, server setup, paid service, or separately downloaded runtime on standard Windows 10/11 with the built-in .NET Framework. Keep the launcher beside the **app** directory. It serves packaged assets on the laptop’s loopback interface. Manage the source through ChatGPT and GitHub.

## Try a first ledger

For a practice run, use a separate regular browser profile. Add a Cash wallet with **COP 200.000**. In **Obligations**, add one **COP 100.000** installment due today. Current Balance is **COP 200.000**, Real Balance is **COP 100.000**, and debt is **COP 100.000**. Record a **COP 40.000** payment against the installment. Current becomes **COP 160.000**, Real stays **COP 100.000**, and debt becomes **COP 60.000**. Open the installment to see its linked movement. If you already entered the expense, choose **Link existing movement**.

## Back up and recover

Choose **Data & Settings → Export full backup**. Save the readable financial file locally. Clearing site data, using a temporary profile, or losing the profile can remove records. Keep a full backup separate from the package. CSV is for reporting. Full JSON backup is for recovery. Keep real backups, screenshots and CSV files off the public repository.

Choose **Data & Settings → Restore backup**, select the file, inspect its totals, and confirm the replacement. An older backup replaces newer entries. The original file and source device retain their copies.

If the launcher reports a port conflict, close the conflicting application and retry. If you see an empty ledger unexpectedly, check the browser, profile and local address. Before replacing a package, export a full backup, close the old launcher and keep the old package until the new one opens your records.

## Implementation and review

The packaged interface uses plain HTML, CSS and JavaScript. Launcher source is in **launcher/StartWallapp.cs**. The **app** directory contains the ledger engine, persistence and interface. Maintainers with Node available can run `node --test tests/ledger.test.mjs`. On Windows the built-in .NET Framework C# compiler can build the launcher as a Windows executable with references to System.Windows.Forms.dll and System.Drawing.dll. Neither step is required to use the ZIP.

The [functional specification](docs/Wallapp_Functional_Specification.md) defines final release acceptance. This is a browser preview. Android migration, a separate Chrome acceptance run, exhaustive keyboard/screen-reader checks and the full release matrix remain open. The preview stores each concept with its subcategory label. Editing that label updates the selected concept. Shared subcategory renaming across concepts remains a catalog enhancement.
