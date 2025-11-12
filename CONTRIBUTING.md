# Contributing to APEConfidence

Thank you for your interest in contributing to APEConfidence! This document provides guidelines and instructions for contributing.

## Development Setup

1. Fork the repository
2. Clone your fork:
   ```bash
   git clone https://github.com/yourusername/ape-confidence.git
   cd ape-confidence
   ```

3. Install dependencies:
   ```bash
   npm install
   ```

4. Set up your local environment:
   ```bash
   cp .env.example .env
   # Edit .env with your configuration
   ```

5. Run the database migrations:
   ```bash
   npm run migrate
   ```

6. Start the development server:
   ```bash
   npm run dev
   ```

## Code Style

- Use TypeScript for all new code
- Follow existing code style and conventions
- Run `npm run lint` before committing
- Use meaningful variable and function names
- Add comments for complex logic

## Project Structure

```
src/
├── api/          # REST API routes
├── config/       # Configuration management
├── db/           # Database connection and migrations
├── scripts/      # Utility scripts
├── services/     # Core business logic
│   ├── farcaster.ts      # Farcaster integration
│   ├── scoring.ts        # APEConfidence scoring
│   ├── scheduler.ts      # Tiered updates
│   ├── clanker-monitor.ts # Token launch monitoring
│   ├── token-analysis.ts # Token evaluation
│   ├── trading.ts        # Automated trading
│   └── redis.ts          # Cache management
├── types/        # TypeScript type definitions
└── index.ts      # Application entry point
```

## Making Changes

1. Create a new branch:
   ```bash
   git checkout -b feature/your-feature-name
   ```

2. Make your changes

3. Test your changes:
   ```bash
   npm test
   npm run lint
   ```

4. Commit your changes:
   ```bash
   git add .
   git commit -m "Description of changes"
   ```

5. Push to your fork:
   ```bash
   git push origin feature/your-feature-name
   ```

6. Create a Pull Request

## Pull Request Guidelines

- Provide a clear description of the changes
- Include any relevant issue numbers
- Ensure all tests pass
- Update documentation if needed
- Keep PRs focused and atomic

## Feature Requests

Have an idea for APEConfidence? Open an issue with:
- Clear description of the feature
- Use cases and benefits
- Any implementation ideas

## Bug Reports

Found a bug? Open an issue with:
- Steps to reproduce
- Expected behavior
- Actual behavior
- Environment details (Node version, OS, etc.)
- Error messages and logs

## Areas for Contribution

Here are some areas where we'd love contributions:

- **Frontend Dashboard**: Build a web UI for viewing scores and launches
- **Price Tracking**: Integrate DEX APIs for token price tracking
- **Advanced Scoring**: Improve the APEConfidence algorithm
- **Testing**: Add unit and integration tests
- **Documentation**: Improve docs and add tutorials
- **Bot Integration**: Discord/Telegram bots
- **ML Features**: Machine learning for better predictions

## Code of Conduct

- Be respectful and inclusive
- Provide constructive feedback
- Focus on the code, not the person
- Help others learn and grow

## Questions?

Feel free to open an issue or reach out on Discord!

Thank you for contributing! 🚀
