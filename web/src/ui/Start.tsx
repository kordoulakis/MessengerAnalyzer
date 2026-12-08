import { DropArea } from "./DropArea";

export function Start({ onFiles, onError }: { onFiles(files: File[]): void; onError(): void }) {
  return (
    <main className="narrow">
      <h1 className="t-wordmark">Nostos</h1>
      <p className="lede">See how you talk: statistics and charts from your chat history.</p>
      <p className="privacy">Your chats never leave this device. Nothing is uploaded.</p>
      <DropArea onFiles={onFiles} onError={onError} />
      <section className="howto">
        <h2 className="t-card">How to get your chats</h2>
        <details>
          <summary>Messenger</summary>
          <ol>
            <li>
              On Facebook, open <strong>Download your information</strong>: <a href="https://www.facebook.com/dyi" target="_blank" rel="noreferrer">facebook.com/dyi</a> (or
              Settings → Accounts Center → Your information and permissions → Download your information). Facebook moves
              these menus around from time to time.
            </li>
            <li>
              Choose <strong>Messages</strong> only, format <strong>JSON</strong> (choose JSON, not HTML), date range{" "}
              <strong>All time</strong>, and request the download. Facebook emails you when it&apos;s ready.
            </li>
            <li>
              Download the zip files. Drop them here as they are: there is no need to unzip them. A large download can
              come in several zips; drop them all together.
            </li>
          </ol>
          <p className="t-note subtle">
            Chats that use end-to-end encryption (the default for new Messenger chats since late 2023) may be missing
            from this download or contain only older messages.
          </p>
        </details>
        <details>
          <summary>Instagram</summary>
          <ol>
            <li>
              In the Instagram app or website, open Accounts Center → Your information and permissions →{" "}
              <strong>Download your information</strong>, and request a download of your <strong>Messages</strong> in
              format <strong>JSON</strong> (choose JSON, not HTML), date range <strong>All time</strong>.
            </li>
            <li>Download the zip files and drop them here as they are.</li>
          </ol>
          <p className="t-note subtle">
            Instagram and Messenger downloads look the same. Nostos tells them apart automatically; if it guesses wrong,
            you can switch above the charts.
          </p>
        </details>
        <details>
          <summary>WhatsApp</summary>
          <ol>
            <li>
              Open the chat on your phone.
              <ul>
                <li>
                  <strong>Android:</strong> ⋮ → More → <strong>Export chat</strong> → <strong>Without media</strong>. You
                  get a file like <em>WhatsApp Chat with Alex.txt</em>.
                </li>
                <li>
                  <strong>iPhone:</strong> tap the contact&apos;s name → <strong>Export Chat</strong> →{" "}
                  <strong>Without Media</strong>. You get a zip like <em>WhatsApp Chat - Alex.zip</em>.
                </li>
              </ul>
            </li>
            <li>Drop the .txt file, or the zip, here as it is.</li>
          </ol>
          <p className="t-note subtle">
            WhatsApp writes times in your phone&apos;s local time, without a timezone. Nostos reads them in this
            browser&apos;s timezone. Photos, calls and deleted messages are recognised when the phone&apos;s language is
            English; in other languages they count as text messages.
          </p>
        </details>
      </section>
    </main>
  );
}
