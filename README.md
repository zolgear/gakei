# GAKEI

English | [日本語](docs/ja/README.md)

**GAKEI keeps a record of your AI image generation, like a family tree.** You run it on your own computer or server. The name comes from the Japanese words for image (画, *ga*) and lineage (系, *kei*).

https://github.com/user-attachments/assets/6a5f1e38-c58f-46fe-8f6a-469292c20d9b

## Why we made it

Generating an image in a chat is easy. Keeping track of the results is not. Once an image has several sources or has been edited many times, it is hard to look back and see what it was made from, and with which model and prompt.

This matters most in work that handles copyrighted material, such as exploring design ideas or making layout roughs. You may have to prove to the rights holder that no AI was used in the final product, or that AI was used only for the roughs.

GAKEI focuses on recording how images were generated, so that people can put image generation to use in the right way.

## Focused on records, and on getting work in and out

There are many tools that help you generate images. GAKEI keeps its generation screen to what the image APIs offer, and puts its effort into the records and into importing and exporting the results.

- **Every generation is recorded automatically.** The prompt, parameters, input images, model, date and time, and results are saved. Failed generations are saved too.
- **The lineage graph shows what came from what.** Follow it like a family tree, and start again from any image along the way.
- **The record travels with the image.** Export the source images and their history as a ZIP. The recipient can view it in a browser, or import it into their own GAKEI and continue.
- **Everything is stored on your side.** Images and records stay on your computer or server. To generate, prompts and input images are sent to the image model you choose: OpenAI, or a ComfyUI or Stable Diffusion WebUI that you run.

![A lineage graph: a daytime café branches into an autumn version and a rainy evening](docs/images/lineage-branch-en.webp)

There is also a feature for limiting copyrighted material you have been entrusted with to permitted people and purposes ([IP materials](docs/ip-materials.md), beta).

## Lineage inside PNG files

When you download a PNG at full resolution, GAKEI embeds the lineage of the image in the file as metadata.

- **What is embedded:** the model, prompt, parameters, and date and time of each generation the image goes back to, and how the images are connected. The source images themselves are not included.
- **The file carries its own history.** Import it into another GAKEI, and you can follow it in the lineage graph. Bring it back to the GAKEI it came from, and it is recognized as the original image and joins the same lineage.
- **PNG only.** You can also generate JPEG, WebP, and other formats, but the downloaded images do not contain the lineage. In that case, export a ZIP with the record.
- **Be careful who you give the file to.** It contains your prompts. Also, other software and social networks may remove the metadata.

The embedded information is not digitally signed and can be altered, so a GAKEI that imports it shows it as "unverified". The authoritative record is the one in the GAKEI that generated the image.

## Why use it with AI agents

Instead of giving an AI agent your image API key, you can have it generate through GAKEI's [MCP server](docs/mcp.md) (off by default).

- **What the agent generates is recorded too.** You can see which prompts it used and which images it combined, so you can check later whether copyrighted material was mixed in by mistake.
- **The agent can concentrate on its task.** GAKEI handles searching and grouping the generated images, so the agent does not need its own way to manage them.
- **You don't hand over the API key.** This lowers the risk of the agent leaking it by accident. You can also limit how many generations it makes per hour.

## Documentation

- [Getting started](docs/getting-started.md): install GAKEI on your PC and start it
- [Docker](docs/docker.md): run it on a server
- [Features](docs/features.md): everything GAKEI can do, with links to the guides
- [Using GAKEI from an AI agent (MCP)](docs/mcp.md): how to enable it, and the tools it offers
- [Configuration](docs/configuration.md): environment variables and where data is stored
- [Development](docs/development.md): build, test, and change GAKEI

## License

[Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for copyright notices.
