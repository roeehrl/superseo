# The GitHub Actions workflows

These files are the continuous integration of chapter 26. GitHub runs a workflow only from
`.github/workflows/`, and a push that adds a file there needs the `workflow` permission. A copy is kept here
so that the files are in the repository when a push without that permission made them.

To turn them on, from the root of the repository:

```
mkdir -p .github/workflows
cp infra/ci/github-workflows/*.yml .github/workflows/
git add .github/workflows && git commit -m "Turn on continuous integration" && git push
```
