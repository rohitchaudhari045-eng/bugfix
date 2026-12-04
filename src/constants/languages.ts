import type { LanguageOption, ResultCategoryMeta } from '../types/codeguard'

export const SUPPORTED_LANGUAGES: readonly LanguageOption[] = [
  {
    id: 'python',
    label: 'Python',
    monacoLanguage: 'python',
    fileExtension: '.py',
    supportsLocalAnalysis: true,
    starterCode: `def calculate_discount(price: float, rate: float) -> float:
    """Calculate the discounted price for an item."""
    if price < 0:
        raise ValueError("Price cannot be negative")
    return price * (1 - rate)


def main() -> None:
    items = [49.99, 120.0, 15.5]
    discounted = [calculate_discount(item, 0.15) for item in items]
    print(f"Discounted totals: {discounted}")


if __name__ == "__main__":
    main()
`,
  },
  {
    id: 'javascript',
    label: 'JavaScript',
    monacoLanguage: 'javascript',
    fileExtension: '.js',
    supportsLocalAnalysis: true,
    starterCode: `function formatUserSession(user, options = {}) {
  const { includeRole = true } = options;
  if (!user || !user.id) {
    return null;
  }

  return {
    id: user.id,
    displayName: user.name ?? 'Anonymous',
    role: includeRole ? user.role : undefined,
    activeAt: new Date().toISOString(),
  };
}

const sampleSession = formatUserSession({ id: 'usr_104', name: 'Ada' });
console.log(sampleSession);
`,
  },
  {
    id: 'java',
    label: 'Java',
    monacoLanguage: 'java',
    fileExtension: '.java',
    supportsLocalAnalysis: false,
    starterCode: `import java.util.List;

public class OrderSummary {
    public static double calculateSubtotal(List<Double> prices) {
        if (prices == null || prices.isEmpty()) {
            return 0.0;
        }
        return prices.stream()
            .mapToDouble(Double::doubleValue)
            .sum();
    }

    public static void main(String[] args) {
        List<Double> prices = List.of(24.50, 19.99, 8.25);
        System.out.println("Subtotal: " + calculateSubtotal(prices));
    }
}
`,
  },
  {
    id: 'cpp',
    label: 'C++',
    monacoLanguage: 'cpp',
    fileExtension: '.cpp',
    supportsLocalAnalysis: false,
    starterCode: `#include <iostream>
#include <numeric>
#include <vector>

double computeAverage(const std::vector<int>& values) {
    if (values.empty()) {
        return 0.0;
    }
    const long long sum = std::accumulate(values.begin(), values.end(), 0LL);
    return static_cast<double>(sum) / static_cast<double>(values.size());
}

int main() {
    const std::vector<int> samples{12, 18, 24, 30};
    std::cout << "Average: " << computeAverage(samples) << '\\n';
    return 0;
}
`,
  },
] as const

export const RESULT_CATEGORIES: readonly ResultCategoryMeta[] = [
  {
    id: 'bugs',
    title: 'Bugs',
    description: 'Logic defects, unsafe comparisons, and common runtime traps',
    emptyStateTitle: 'No bug findings',
    emptyStateDetail:
      'No matching bug patterns were detected by local static rules.',
  },
  {
    id: 'security',
    title: 'Security',
    description: 'Code injection, unsafe deserialization, and hardcoded secrets',
    emptyStateTitle: 'No security findings',
    emptyStateDetail:
      'No matching security anti-patterns were detected by local static rules.',
  },
  {
    id: 'quality',
    title: 'Code Quality',
    description: 'Maintainability, scoping, and readability issues',
    emptyStateTitle: 'No quality findings',
    emptyStateDetail:
      'No matching code quality issues were detected by local static rules.',
  },
  {
    id: 'suggestions',
    title: 'Suggestions',
    description: 'Refactoring opportunities, typing, and cleanup notes',
    emptyStateTitle: 'No suggestions',
    emptyStateDetail:
      'No additional rule-based suggestions were triggered for this snippet.',
  },
] as const
