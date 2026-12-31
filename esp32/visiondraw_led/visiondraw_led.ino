/*
  VisionDraw ESP32-CAM LED control (Arduino IDE)

  What it does:
  - Starts a WiFi Access Point (ESP32-CAM's own WiFi)
  - Hosts a tiny HTTP server
  - Turns the onboard white flash LED (GPIO 4) ON/OFF via HTTP

  Endpoints:
    GET /led?on=1   -> LED ON  (GPIO 4 HIGH)
    GET /led?on=0   -> LED OFF (GPIO 4 LOW)
    GET /status     -> JSON status
    GET /           -> small info page

  How to use (Arduino IDE):
  1. Install ESP32 boards in Arduino IDE (Boards Manager: "esp32" by Espressif).
  2. Select board: "AI Thinker ESP32-CAM" (or your ESP32-CAM board).
  3. Connect the ESP32-CAM with a USB-TTL adapter (IO0->GND for flashing).
  4. Upload this sketch.
  5. On your laptop, connect to WiFi network: VisionDraw-ESP32  (password: visiondraw123)
  6. Open the VisionDraw web page (#/esp-cam) and keep base URL as http://192.168.4.1

  Note: This sketch controls ONLY the LED. It does not stream camera video.
*/

#include <WiFi.h>
#include <WebServer.h>

// ====== CONFIG ======
const char* AP_SSID = "VisionDraw-ESP32";
const char* AP_PASS = "visiondraw123"; // min 8 chars for WPA2; set "" for open AP

// AI Thinker ESP32-CAM onboard flash LED is GPIO 4.
// (GPIO 33 is the small red status LED on many boards - not used here.)
const int LED_PIN = 4;
// ====================

WebServer server(80);
bool ledOn = false;

void setLed(bool on) {
  ledOn = on;
  digitalWrite(LED_PIN, on ? HIGH : LOW);
}

void sendCors() {
  // Allow the web app (running on laptop browser) to call this device.
  server.sendHeader("Access-Control-Allow-Origin", "*");
  server.sendHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  server.sendHeader("Access-Control-Allow-Headers", "Content-Type");
}

void handleOptions() {
  sendCors();
  server.send(204);
}

void handleRoot() {
  sendCors();
  String html =
    "<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
    "<title>VisionDraw ESP32-CAM</title>"
    "<style>body{font-family:system-ui,sans-serif;padding:24px;line-height:1.5}code{background:#f2f2f6;padding:2px 5px;border-radius:4px}</style>"
    "</head><body>"
    "<h2>VisionDraw ESP32-CAM LED control</h2>"
    "<p>LED (GPIO 4) is: <strong>" + String(ledOn ? "ON" : "OFF") + "</strong></p>"
    "<p><a href='/led?on=1'>/led?on=1</a> (ON) &nbsp; <a href='/led?on=0'>/led?on=0</a> (OFF)</p>"
    "<p><a href='/status'>/status</a></p>"
    "<p>Use this base URL in the VisionDraw web app: <code>http://" + WiFi.softAPIP().toString() + "</code></p>"
    "</body></html>";
  server.send(200, "text/html; charset=utf-8", html);
}

void handleLed() {
  sendCors();
  if (!server.hasArg("on")) {
    server.send(400, "application/json", "{\"ok\":false,\"error\":\"missing on=1 or on=0\"}");
    return;
  }
  String v = server.arg("on");
  bool on = (v == "1" || v == "true" || v == "on");
  setLed(on);
  String body = String("{\"ok\":true,\"led\":") + (ledOn ? "true" : "false") + ",\"pin\":4}";
  server.send(200, "application/json", body);
  Serial.print("LED -> ");
  Serial.println(ledOn ? "ON" : "OFF");
}

void handleStatus() {
  sendCors();
  String body = String("{\"ok\":true,\"led\":") + (ledOn ? "true" : "false") +
                ",\"pin\":4,\"ip\":\"" + WiFi.softAPIP().toString() + "\"}";
  server.send(200, "application/json", body);
}

void handleNotFound() {
  sendCors();
  server.send(404, "application/json", "{\"ok\":false,\"error\":\"not found\"}");
}

void setup() {
  Serial.begin(115200);
  delay(200);

  pinMode(LED_PIN, OUTPUT);
  setLed(false);

  WiFi.mode(WIFI_AP);
  bool apOk = WiFi.softAP(AP_SSID, AP_PASS);
  delay(100);

  Serial.println();
  Serial.println("=== VisionDraw ESP32-CAM ===");
  Serial.print("AP started: ");
  Serial.println(apOk ? "YES" : "NO");
  Serial.print("SSID: ");
  Serial.println(AP_SSID);
  Serial.print("Password: ");
  Serial.println(AP_PASS);
  Serial.print("IP address: ");
  Serial.println(WiFi.softAPIP()); // usually 192.168.4.1
  Serial.println("Endpoints: /led?on=1  /led?on=0  /status");

  server.on("/", HTTP_GET, handleRoot);
  server.on("/led", HTTP_GET, handleLed);
  server.on("/status", HTTP_GET, handleStatus);
  server.on("/led", HTTP_OPTIONS, handleOptions);
  server.on("/status", HTTP_OPTIONS, handleOptions);
  server.onNotFound(handleNotFound);
  server.begin();
  Serial.println("HTTP server ready.");
}

void loop() {
  server.handleClient();
}
