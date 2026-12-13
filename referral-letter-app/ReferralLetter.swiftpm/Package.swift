// swift-tools-version: 5.9

// 紹介状（診療情報提供書）アプリ
// Mac の Xcode、または iPad の Swift Playgrounds で開いてください。

import PackageDescription
import AppleProductTypes

let package = Package(
    name: "ReferralLetter",
    platforms: [
        .iOS("16.0")
    ],
    products: [
        .iOSApplication(
            name: "紹介状",
            targets: ["AppModule"],
            bundleIdentifier: "jp.miraidental.referralletter",
            teamIdentifier: "",
            displayVersion: "1.0",
            bundleVersion: "1",
            appIcon: .asset("AppIcon"),
            accentColor: .presetColor(.teal),
            supportedDeviceFamilies: [
                .pad,
                .phone
            ],
            supportedInterfaceOrientations: [
                .portrait,
                .landscapeRight,
                .landscapeLeft,
                .portraitUpsideDown(.when(deviceFamilies: [.pad]))
            ]
        )
    ],
    targets: [
        .executableTarget(
            name: "AppModule",
            path: ".",
            resources: [
                .copy("Web")
            ]
        )
    ]
)
