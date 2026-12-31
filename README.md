# GAKEI

English | [日本語](docs/ja/README.md)

**An image generation tool that records how your AI images were made, and makes it visible.** You run it on your own computer or server.

https://github.com/user-attachments/assets/6a5f1e38-c58f-46fe-8f6a-469292c20d9b

## Why GAKEI

Making an image with AI takes many attempts. You rewrite the prompt, edit the result, go back, and try again. The images stay in a folder, but how they were made is soon lost.

- You can't tell which prompt, settings, or source image produced the image you like.
- After many edits, you can't tell which version came from which, so you can't go back and continue from an earlier one.
- When someone asks how an image was made, you can't explain it.
- You can hand over the image, but not the work behind it.

GAKEI is made to solve these problems.

## Who it is for

- People who make images with AI by trying and revising many times
- People who use AI images in their work and need to explain how they were made
- Teams that want to keep their images and records on their own computer or server

## What it does

- **Records every run automatically.** The prompt, parameters, input images, model, date and time, and results are saved each time you generate or edit. Failed runs are saved too.
- **Shows how images are connected.** Follow the lineage graph to see which image came from which, and start again from any of them.
- **Hands over the record with the image.** Export the images and their history as a ZIP. The recipient can view it in a browser, or import it into their own GAKEI and continue.
- **Keeps the data with you.** Images and records are stored on your computer or server. Prompts and input images are sent to the image model you choose: OpenAI, or a ComfyUI or Stable Diffusion WebUI that you run.

![A lineage graph: a daytime café branches into an autumn version and a rainy evening](docs/images/lineage-branch-en.webp)

## Documentation

- [Getting started](docs/getting-started.md): install GAKEI on your PC and start it
- [Docker](docs/docker.md): run it on a server
- [Features](docs/features.md): everything GAKEI can do, with links to the guides
- [Configuration](docs/configuration.md): environment variables and where data is stored
- [Development](docs/development.md): build, test, and change GAKEI

## License

[Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for copyright notices.
